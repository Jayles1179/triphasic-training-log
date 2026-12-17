import SwiftUI
import StoreKit
import WebKit
import Capacitor

// The app's root view: Capacitor's web view, hosted by CGABridgeViewController
// so the native CGA plugin is registered before the bundled pages load.
// (All CGA native code lives in this file, which the Xcode project already
// compiles — no project-file surgery needed.)
public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        CGABridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

final class CGABridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(CGANativePlugin())
        // On the CGA training pages (app.cgaathletics.fit) add one compact
        // "Profile" control that returns to the app's own account screens
        // (membership, Manage Subscription, Restore, Rate, delete account).
        let script = """
        (function(){
          if (location.hostname !== 'app.cgaathletics.fit') return;
          function add(){
            if (document.getElementById('cga-native-profile')) return;
            var a = document.createElement('a');
            a.id = 'cga-native-profile';
            a.href = 'capacitor://localhost/#profile';
            a.setAttribute('aria-label', 'Profile and membership');
            a.textContent = 'Profile';
            a.style.cssText = 'position:fixed;z-index:2147483000;top:calc(env(safe-area-inset-top) + 8px);right:12px;' +
              'padding:6px 12px;border-radius:999px;background:rgba(20,24,30,.92);border:1px solid #445064;' +
              'color:#f5f7fa;font:600 13px/1.2 -apple-system,system-ui,sans-serif;text-decoration:none;';
            document.body.appendChild(a);
          }
          if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
        })();
        """
        webView?.configuration.userContentController.addUserScript(
            WKUserScript(source: script, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
    }
}

// CGANative: StoreKit 2 membership, Apple's subscription management sheet,
// the native App Store rating prompt, and the workout-finished signal.
// Payment is Apple's; every purchase's signed JWS goes to the CGA server,
// which verifies it before granting anything.
@objc(CGANativePlugin)
public class CGANativePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "CGANativePlugin"
    public let jsName = "CGANative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getProduct", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "currentEntitlements", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restorePurchases", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "manageSubscriptions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "workoutFinished", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openReviewPage", returnType: CAPPluginReturnPromise)
    ]
    private var updatesTask: Task<Void, Never>?

    override public func load() {
        // Renewals, refunds, Ask to Buy approvals and purchases made on
        // other devices arrive here; the page forwards them to the server.
        updatesTask = Task.detached { [weak self] in
            for await update in Transaction.updates {
                if case .verified(let transaction) = update {
                    await transaction.finish()
                    self?.notifyListeners("transactionUpdate", data: ["jws": update.jwsRepresentation])
                }
            }
        }
    }

    deinit { updatesTask?.cancel() }

    private func unitName(_ unit: Product.SubscriptionPeriod.Unit) -> String {
        switch unit {
        case .day: return "day"
        case .week: return "week"
        case .month: return "month"
        case .year: return "year"
        @unknown default: return "period"
        }
    }

    // Localized price, period and introductory-offer eligibility from the
    // App Store — the paywall never hard-codes the price or the trial.
    @objc func getProduct(_ call: CAPPluginCall) {
        guard let id = call.getString("productId") else { call.reject("productId required"); return }
        Task {
            do {
                guard let product = try await Product.products(for: [id]).first else {
                    call.reject("The membership is not available from the App Store right now.")
                    return
                }
                var result: [String: Any] = [
                    "id": product.id,
                    "displayName": product.displayName,
                    "description": product.description,
                    "displayPrice": product.displayPrice,
                    "introEligible": false
                ]
                if let subscription = product.subscription {
                    result["periodValue"] = subscription.subscriptionPeriod.value
                    result["periodUnit"] = unitName(subscription.subscriptionPeriod.unit)
                    let eligible = await subscription.isEligibleForIntroOffer
                    if let offer = subscription.introductoryOffer {
                        result["introEligible"] = eligible
                        result["introOffer"] = [
                            "freeTrial": offer.paymentMode == .freeTrial,
                            "displayPrice": offer.displayPrice,
                            "periodValue": offer.period.value,
                            "periodUnit": unitName(offer.period.unit)
                        ]
                    }
                }
                call.resolve(result)
            } catch {
                call.reject("Could not reach the App Store: \(error.localizedDescription)")
            }
        }
    }

    @objc func purchase(_ call: CAPPluginCall) {
        guard let id = call.getString("productId") else { call.reject("productId required"); return }
        let token = call.getString("appAccountToken").flatMap { UUID(uuidString: $0) }
        Task {
            do {
                guard let product = try await Product.products(for: [id]).first else {
                    call.reject("The membership is not available from the App Store right now.")
                    return
                }
                var options: Set<Product.PurchaseOption> = []
                if let token { options.insert(.appAccountToken(token)) }
                let result = try await product.purchase(options: options)
                switch result {
                case .success(let verification):
                    if case .verified(let transaction) = verification {
                        await transaction.finish()
                        call.resolve(["status": "purchased", "jws": verification.jwsRepresentation])
                    } else {
                        call.reject("The App Store could not verify this purchase.")
                    }
                case .userCancelled:
                    call.resolve(["status": "cancelled"])
                case .pending:
                    call.resolve(["status": "pending"])
                @unknown default:
                    call.resolve(["status": "unknown"])
                }
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    private func entitlementJWS() async -> [String] {
        var list: [String] = []
        for await entitlement in Transaction.currentEntitlements {
            if case .verified = entitlement { list.append(entitlement.jwsRepresentation) }
        }
        return list
    }

    @objc func currentEntitlements(_ call: CAPPluginCall) {
        Task { call.resolve(["transactions": await entitlementJWS()]) }
    }

    // Restore Purchases: sync with the App Store (may ask the customer to
    // sign in to their Apple ID), then return the verified entitlements.
    @objc func restorePurchases(_ call: CAPPluginCall) {
        Task {
            do {
                try await AppStore.sync()
                call.resolve(["transactions": await entitlementJWS()])
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    @MainActor private func activeScene() -> UIWindowScene? {
        UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }
    }

    // Apple's own subscription management sheet (cancel, change, renew).
    @objc func manageSubscriptions(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard let scene = activeScene() else { call.reject("No active window"); return }
            do {
                try await AppStore.showManageSubscriptions(in: scene)
                call.resolve()
            } catch {
                if let url = URL(string: "https://apps.apple.com/account/subscriptions") {
                    await UIApplication.shared.open(url)
                }
                call.resolve()
            }
        }
    }

    // Natural stopping point after a finished workout. Asks Apple for the
    // rating prompt only after 3+ finished workouts, at most once per app
    // version and never within 120 days of the last ask; Apple still
    // decides whether anything appears (and caps it at 3 a year).
    @objc func workoutFinished(_ call: CAPPluginCall) {
        let count = call.getInt("completedWorkouts") ?? 0
        let defaults = UserDefaults.standard
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        let last = defaults.double(forKey: "cga.review.lastAsked")
        let recentlyAsked = last > 0 && Date().timeIntervalSince1970 - last < 120 * 86400
        guard count >= 3, !recentlyAsked, defaults.string(forKey: "cga.review.version") != version else {
            call.resolve(["requested": false])
            return
        }
        Task { @MainActor in
            guard let scene = activeScene() else { call.resolve(["requested": false]); return }
            defaults.set(Date().timeIntervalSince1970, forKey: "cga.review.lastAsked")
            defaults.set(version, forKey: "cga.review.version")
            AppStore.requestReview(in: scene)
            call.resolve(["requested": true])
        }
    }

    // Profile → "Rate CGA Athletics": the App Store write-a-review page.
    @objc func openReviewPage(_ call: CAPPluginCall) {
        let appId = (Bundle.main.object(forInfoDictionaryKey: "CGAAppStoreID") as? String ?? "").trimmingCharacters(in: .whitespaces)
        guard !appId.isEmpty, let url = URL(string: "https://apps.apple.com/app/id\(appId)?action=write-review") else {
            call.reject("Ratings open once CGA Athletics is live on the App Store.")
            return
        }
        Task { @MainActor in
            await UIApplication.shared.open(url)
            call.resolve()
        }
    }
}
