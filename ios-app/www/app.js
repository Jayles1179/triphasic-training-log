// CGA Athletics — the iOS app's bundled screens: welcome, account, the
// membership paywall (StoreKit 2), the personalized assessment, the program
// recommendation and Profile. Training itself opens on the shared CGA
// engine at app.cgaathletics.fit through a one-time sign-in handoff, so
// there is one programming engine, not an app copy of it.
"use strict";
const API = "https://app.cgaathletics.fit";
const PRODUCT_ID = "fit.cgaathletics.membership.monthly";
const LINKS = {
  terms: "https://cgaathletics.fit/terms",
  privacy: "https://cgaathletics.fit/privacy",
  support: "https://cgaathletics.fit/support",
  recover: "https://app.cgaathletics.fit/recover",
  subscription: "https://cgaathletics.fit/subscription",
  eula: "https://www.apple.com/legal/internet-services/itunes/dev/stdeula/"
};
const cap = window.Capacitor;
const native = cap?.isNativePlatform?.() ? cap.Plugins : null;
const store = native?.CGANative ?? null;
const app = document.getElementById("app");
const S = { token: null, me: null, product: null, answers: {}, step: 0, result: null, ageToken: null, legal: null };

// ---------- small helpers ----------
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function toast(text) {
  const el = document.getElementById("toast");
  el.textContent = text; el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 3600);
}
async function prefGet(key) {
  if (native?.Preferences) return (await native.Preferences.get({ key })).value;
  return localStorage.getItem(key);
}
async function prefSet(key, value) {
  if (native?.Preferences) return value === null ? native.Preferences.remove({ key }) : native.Preferences.set({ key, value });
  return value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value);
}
async function api(path, { method = "GET", body, auth = true } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (auth && S.token) headers.Authorization = "Bearer " + S.token;
  let response;
  try {
    response = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error("No connection. Check your internet and try again.");
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && auth && S.token && !["/api/app/login", "/api/app/delete"].includes(path)) {
    await signOut(false);
    throw new Error("Please sign in again.");
  }
  if (!response.ok) {
    const error = new Error(data.error || "Something went wrong. Try again.");
    error.code = data.code || ""; error.status = response.status;
    throw error;
  }
  return data;
}
function openExternal(url) { window.open(url, "_blank"); }
const linksHTML = (extra = "") => `<div class="links">${extra}
  <a href="${LINKS.terms}" target="_blank" rel="noopener">Terms of Use</a>
  <a href="${LINKS.privacy}" target="_blank" rel="noopener">Privacy Policy</a>
  <a href="${LINKS.support}" target="_blank" rel="noopener">Support</a></div>`;
function show(html) { app.innerHTML = html; window.scrollTo(0, 0); app.querySelector("h1")?.focus?.(); }
const fmtDate = iso => iso ? new Date(iso).toLocaleDateString(undefined, { month: "long", day: "numeric" }) : "";

// ---------- membership ----------
async function loadProduct() {
  if (!store) return null;
  try { S.product = await store.getProduct({ productId: PRODUCT_ID }); }
  catch { S.product = null; }
  return S.product;
}
async function sendTransactions(list) {
  if (!list?.length || !S.token) return null;
  const pending = JSON.parse(await prefGet("cga.pendingTx") || "[]");
  const all = [...new Set([...pending, ...list])];
  try {
    const result = await api("/api/app/transactions", { method: "POST", body: { signedTransactions: all } });
    await prefSet("cga.pendingTx", null);
    if (S.me) S.me.membership = result.membership;
    return result.membership;
  } catch (error) {
    // A Sandbox-only request is refused for an ordinary account and can never
    // succeed on retry, so drop it instead of blocking later purchases.
    // Other failures stay for the next launch; Apple's server notification
    // also reaches the CGA server independently.
    if (error.code === "SANDBOX_NOT_ALLOWED") await prefSet("cga.pendingTx", null);
    else if (!/already linked/.test(error.message)) await prefSet("cga.pendingTx", JSON.stringify(all.slice(-20)));
    throw error;
  }
}
async function refreshMe() { S.me = await api("/api/app/me"); return S.me; }
async function quietSync() {
  if (!store || !S.token) return;
  try {
    const { transactions } = await store.currentEntitlements();
    if (transactions?.length) await sendTransactions(transactions);
    else {
      const pending = JSON.parse(await prefGet("cga.pendingTx") || "[]");
      if (pending.length) await sendTransactions([]).catch(() => {});
    }
  } catch { /* offline or conflict: Profile shows the server's view */ }
}
function membershipLine(m) {
  if (!m) return { pill: "", text: "" };
  if (m.provider === "web") {
    switch (m.state) {
      case "trial": return { pill: '<span class="pill ok">FREE TRIAL</span>', text: `Your free week runs until ${fmtDate(m.expiresAt)}. ${m.autoRenew ? "Then it renews monthly at $7.99 unless you cancel." : "Renewal is off — access continues until then."}` };
      case "active": return { pill: '<span class="pill ok">ACTIVE</span>', text: `Renews ${fmtDate(m.expiresAt)} at $7.99/month.` };
      case "cancelled_active": return { pill: '<span class="pill">CANCELLED</span>', text: `Renewal is off. Your access continues until ${fmtDate(m.expiresAt)}.` };
      case "billing_retry": return { pill: '<span class="pill warn">PAYMENT ISSUE</span>', text: "Training is paused until Stripe can renew your membership. Update your payment method in Manage membership, or cancel your web membership." };
      case "refunded": return { pill: '<span class="pill">REFUNDED</span>', text: m.canCancel ? "This web membership was refunded and is still open at Stripe. Cancel it to stop future billing." : "This web membership was refunded. Your training history is saved — you can subscribe again any time." };
      case "disputed": return { pill: '<span class="pill">PAYMENT DISPUTE</span>', text: m.canCancel ? "This web membership has an open payment dispute. Cancel it to stop future billing, or contact Support." : "This web membership has an open payment dispute. Contact Support if you need help." };
      case "expired": return { pill: '<span class="pill">ENDED</span>', text: "Your web membership has ended. Your training history is saved — reactivate any time." };
      default: return { pill: '<span class="pill">NOT ACTIVE</span>', text: "Start your membership to open your training." };
    }
  }
  switch (m.state) {
    case "trial": return { pill: '<span class="pill ok">FREE TRIAL</span>', text: `Your free week runs until ${fmtDate(m.expiresAt)}. ${m.autoRenew ? "Then it renews monthly unless you cancel." : "Renewal is off — access continues until then."}` };
    case "active": return { pill: '<span class="pill ok">ACTIVE</span>', text: `Renews ${fmtDate(m.expiresAt)}.` };
    case "cancelled_active": return { pill: '<span class="pill">CANCELLED</span>', text: `Renewal is off. Your access continues until ${fmtDate(m.expiresAt)}.` };
    case "grace": return { pill: '<span class="pill warn">PAYMENT ISSUE</span>', text: "Apple couldn’t renew your membership. Update your payment method in Manage Subscription to keep training." };
    case "billing_retry": return { pill: '<span class="pill warn">PAYMENT ISSUE</span>', text: "Training is paused until Apple can renew your membership. Update your payment method in Manage Subscription." };
    case "expired": return { pill: '<span class="pill">ENDED</span>', text: "Your membership has ended. Your training history is saved — reactivate any time." };
    case "revoked": return { pill: '<span class="pill">REFUNDED</span>', text: "This membership was refunded. Your training history is saved — you can subscribe again any time." };
    default: return { pill: '<span class="pill">NOT ACTIVE</span>', text: "Start your membership to open your training." };
  }
}

// ---------- screens ----------
function welcome() {
  show(`<img class="logo" src="logo.jpg" alt="CGA Athletics logo">
  <div class="spacer"></div>
  <p class="eyebrow">Strength for life</p>
  <h1 tabindex="-1">Training built around you.</h1>
  <p class="lede">Research-informed strength and conditioning that adapts to your goals, experience, abilities and everyday life.</p>
  <div class="spacer"></div>
  <div class="stack">
    <button class="button" data-go="signup">Create my account</button>
    <button class="button secondary" data-go="signin">I already have an account</button>
  </div>
  <p class="fine">Where Strength Finds Purpose.</p>`);
}
// ---------- adult eligibility (Issue #294) ----------
// A neutral yes/no check runs before the signup form is shown, so no name,
// email or password is collected from a minor or an unknown answer, and no
// trial or purchase offer is shown before eligibility. The server issues a
// short-lived signed token for the registration request; no date of birth or
// ID is collected.
function ageCheck(error = "") {
  show(`<button class="back" data-go="welcome">‹ Back</button>
  <p class="eyebrow">Before you start</p>
  <h1 tabindex="-1">Are you 18 or older?</h1>
  <p>CGA Athletics accounts are for people 18 and older. This answer is only used to check eligibility.</p>
  ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}
  <div class="stack">
    <button class="button" id="age-yes">Yes, I am 18 or older</button>
    <button class="button secondary" id="age-no">No, I am under 18</button>
    <button class="button quiet" id="age-unsure">I’m not sure</button>
  </div>
  ${linksHTML()}`);
}
function ageIneligible() {
  show(`<button class="back" data-go="welcome">‹ Back</button>
  <h1 tabindex="-1">Adults only, for now</h1>
  <p>CGA Athletics accounts and memberships are for people 18 and older. No account was created and nothing you entered was saved.</p>
  <p><a href="${LINKS.support}" target="_blank" rel="noopener">Contact CGA Support</a></p>`);
}
async function confirmAge() {
  try {
    const result = await api("/api/app/age-eligibility", { method: "POST", body: { eligible: true }, auth: false });
    if (!result?.eligible || !result.token) return ageIneligible();
    S.ageToken = result.token;
    // Versioned legal acceptance (Issue #294): inactive by default, so the
    // response is {active:false}. When counsel/owner-approved documents are
    // active the approved text is fetched so it can be read before an
    // affirmative, per-kind acceptance at signup. Optional tracker/marketing
    // consents are never bundled or pre-checked.
    try { S.legal = await api("/api/app/legal-acceptance"); }
    catch { S.legal = { active: false }; }
    return signup();
  } catch (error) { return ageCheck(error.message); }
}
const LEGAL_DOC_LABELS = { terms: "Terms of Use", privacy_notice: "Privacy notice" };
function requiredLegalDocs() {
  if (!S.legal?.active || !Array.isArray(S.legal.documents)) return [];
  return S.legal.documents.filter(doc => doc?.required === true && (doc.kind === "terms" || doc.kind === "privacy_notice"));
}
function signup(error = "") {
  if (!S.ageToken) return ageCheck();
  const legalDocs = requiredLegalDocs();
  const legalFields = legalDocs.map(doc => `<details class="legal-text"><summary>Read the ${esc(LEGAL_DOC_LABELS[doc.kind] ?? doc.kind)} (version ${esc(doc.version)})</summary>${doc.text.map(line => `<p>${esc(line)}</p>`).join("")}</details>
    <label class="check"><input type="checkbox" name="legal-${esc(doc.kind)}" value="1" required> I accept the ${esc(LEGAL_DOC_LABELS[doc.kind] ?? doc.kind)} (version ${esc(doc.version)}).</label>`).join("");
  show(`<button class="back" data-go="welcome">‹ Back</button>
  <p class="eyebrow">Step 1 of 3</p><h1 tabindex="-1">Create your account</h1>
  <p>Your account keeps your program and every workout safe — on any device.</p>
  <form class="stack" id="signup-form" novalidate>
    <label>First name<input name="name" autocomplete="given-name" required maxlength="60"></label>
    <label>Email<input name="email" type="email" autocomplete="email" inputmode="email" required></label>
    <label>Password<input name="password" type="password" autocomplete="new-password" minlength="8" required><small>At least 8 characters.</small></label>
    ${legalFields}
    ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}
    <button class="button" type="submit">Create account</button>
  </form>
  <p class="fine">By creating an account you agree to the Terms of Use and acknowledge the Privacy Policy.</p>
  ${linksHTML()}`);
}
function signin(error = "") {
  show(`<button class="back" data-go="welcome">‹ Back</button>
  <h1 tabindex="-1">Welcome back</h1>
  <p>Sign in to pick up your program and restore your membership.</p>
  <form class="stack" id="signin-form" novalidate>
    <label>Email<input name="email" type="email" autocomplete="username" inputmode="email" required></label>
    <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
    ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}
    <button class="button" type="submit">Sign in</button>
  </form>
  ${linksHTML(`<a href="${LINKS.recover}" target="_blank" rel="noopener">Forgot password or recovery code?</a><a href="${LINKS.support}" target="_blank" rel="noopener">Support</a>`)}`);
}
function memberAgeCheck(error = "") {
  show(`<button class="back" data-go="profile">‹ Profile</button>
  <p class="eyebrow">Before you continue</p>
  <h1 tabindex="-1">Are you 18 or older?</h1>
  <p>CGA Athletics memberships are for people 18 and older. This answer is saved with your account.</p>
  ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}
  <div class="stack">
    <button class="button" id="member-age-yes">Yes, I am 18 or older</button>
    <button class="button quiet" data-go="profile">Not now</button>
  </div>`);
}
async function confirmMemberAge() {
  try {
    await api("/api/app/age-eligibility", { method: "POST", body: { eligible: true } });
    await refreshMe();
    return paywall();
  } catch (error) {
    if (error.status === 401) return welcome();
    toast(error.message);
    return profile();
  }
}
async function paywall({ fromProfile = false } = {}) {
  const account = S.me?.account;
  if (account?.underage) {
    show(`<p class="eyebrow">Membership</p><h1 tabindex="-1">Adults only, for now</h1>
    <p>Your account is on hold because CGA Athletics memberships are for people 18 and older. No purchase is offered here.</p>
    <div class="spacer"></div><button class="button secondary" data-go="profile">Go to Profile</button>
    <p class="fine"><a href="${LINKS.support}" target="_blank" rel="noopener">Contact CGA Support</a> about your account, subscription or deletion.</p>`);
    return;
  }
  // Legacy account without an eligibility record: ask before any price, trial
  // or purchase button is shown. No retroactive attestation is assumed.
  if (account && account.ageEligible === false) return memberAgeCheck();
  show(`<p class="eyebrow">Loading membership…</p>`);
  const product = await loadProduct();
  const m = S.me?.membership;
  const trial = product?.introEligible && product?.introOffer?.freeTrial;
  const trialDays = trial ? (product.introOffer.periodUnit === "week" ? 7 * product.introOffer.periodValue : product.introOffer.periodValue) : 0;
  const price = product ? `${esc(product.displayPrice)}/month` : "";
  const fresh = !m || m.state === "none";
  show(`${fromProfile ? '<button class="back" data-go="profile">‹ Profile</button>' : '<p class="eyebrow">Step 2 of 3</p>'}
  <p class="eyebrow">Strength for life</p>
  <h1 tabindex="-1">Training built around you.</h1>
  <p>Discover research-informed strength and conditioning that adapts to your goals, experience, abilities and everyday life.</p>
  <div class="card brand">
    ${trial ? `<p class="eyebrow" style="margin:0">${trialDays} days free</p><p class="price">Then ${price}</p>`
      : product ? `<p class="price">${esc(product.displayPrice)} <small>/ month</small></p>` : `<p>${store ? "The App Store is unavailable right now. Check your connection and try again." : "Membership is purchased in the CGA Athletics iPhone app."}</p>`}
    <ul class="benefits" style="margin-top:14px">
      <li>Personalized training programs</li><li>Adaptive workout recommendations</li><li>Interactive Personal Trainer</li>
      <li>Exercise demonstrations</li><li>Recovery and readiness monitoring</li><li>Progress and performance tracking</li>
      <li>Access to the CGA training library</li><li>Continually evolving programming</li>
    </ul>
  </div>
  <div class="spacer"></div>
  <div class="stack">
    <button class="button" id="buy" ${product ? "" : "disabled"}>${trial ? "START MY FREE WEEK" : fresh ? "SUBSCRIBE" : "REACTIVATE MEMBERSHIP"}</button>
    <p class="fine" style="margin:0">No long-term commitment. Cancel anytime.</p>
    <p class="fine" style="margin:0">${trial
      ? `Your subscription automatically renews unless cancelled. Eligible new subscribers receive ${trialDays} days free, followed by monthly billing at ${price}. Payment is charged to your Apple ID when the trial ends; cancel at least 24 hours before it ends to avoid being charged.`
      : product ? `${price}, charged to your Apple ID at confirmation. Your subscription automatically renews monthly unless cancelled at least 24 hours before the end of the current period.` : ""}
      Manage or cancel in Settings › your name › Subscriptions.</p>
    <button class="button quiet" id="restore">Restore Purchases</button>
    ${fromProfile ? "" : '<button class="button quiet" data-go="profile">Maybe later</button>'}
  </div>
  ${S.me?.webBilling?.enabled && S.me.webBilling.canStart ? `<button class="button secondary" id="web-subscribe">Subscribe on the web</button>
  <p class="fine" style="margin:0">Secure Stripe checkout: $7.99/month after a 7-day free trial for eligible new subscribers. Manage or cancel any time from Profile.</p>` : ""}
  ${linksHTML(`<a href="${LINKS.eula}" target="_blank" rel="noopener">Terms of Use (EULA)</a><button id="manage">Manage Subscription</button>`)}`);
}
async function webSubscribe() {
  const button = document.getElementById("web-subscribe");
  if (button) { button.disabled = true; button.textContent = "Opening secure checkout…"; }
  try {
    const { url } = await api("/api/app/web/checkout", { method: "POST", body: {} });
    openExternal(url);
    toast("Finish in your browser. Access opens only after Stripe confirms payment.");
  } catch (error) {
    toast(error.message);
    await paywall();
  }
}
async function webPortal() {
  try { const { url } = await api("/api/app/web/portal", { method: "POST", body: {} }); openExternal(url); }
  catch (error) { toast(error.message); }
}
function webCancelStopsNow(m) {
  return ["refunded", "disputed"].includes(m?.state) ||
    (m?.state === "billing_retry" && ["past_due", "unpaid"].includes(String(m?.stripeStatus ?? "")));
}
async function webCancel() {
  const stopNow = webCancelStopsNow(S.me?.membership);
  if (!window.confirm(stopNow ? "Cancel the remaining Stripe subscription? Future billing stops now." : "Cancel your web membership? You keep access until the end of the period you paid for.")) return;
  try {
    const result = await api("/api/app/web/cancel", { method: "POST", body: {} });
    await refreshMe();
    toast(result.accessUntil ? `Cancelled. Access continues until ${fmtDate(result.accessUntil)}.` : "Cancelled.");
    profile();
  } catch (error) { toast(error.message); }
}
async function buy() {
  const button = document.getElementById("buy");
  button.disabled = true; button.textContent = "Connecting to the App Store…";
  try {
    const result = await store.purchase({ productId: PRODUCT_ID, appAccountToken: S.me?.appAccountToken });
    if (result.status === "cancelled") { await paywall(); return; }
    if (result.status === "pending") { toast("Your purchase is waiting for approval. We’ll unlock training as soon as Apple confirms it."); await profile(); return; }
    await sendTransactions([result.jws]);
    await refreshMe();
    if (S.me.membership.entitled) {
      toast(S.me.membership.trial ? "Your free week has started." : "Your membership is active.");
      await offerTrialReminders();
      if (!S.me.assessment) assessment(); else profile();
    } else { toast("Apple hasn’t confirmed the purchase yet. Tap Restore Purchases in a moment."); profile(); }
  } catch (error) {
    toast(error.message || "The purchase didn’t complete.");
    await paywall();
  }
}
async function restore() {
  if (!store) { toast("Restore Purchases works in the iPhone app."); return; }
  try {
    const { transactions } = await store.restorePurchases();
    if (!transactions?.length) { toast("No active CGA Athletics membership was found for this Apple ID."); return; }
    await sendTransactions(transactions);
    await refreshMe();
    toast(S.me.membership.entitled ? "Membership restored." : "Nothing active to restore.");
    S.me.assessment ? profile() : assessment();
  } catch (error) { toast(error.message || "Restore didn’t complete."); }
}

// ---------- assessment ----------
const year = new Date().getFullYear();
const QUESTIONS = [
  { key: "birthYear", title: "About you", why: "CGA programs are for adults 18+. Height and weight are optional coaching context; they never set your lifting loads.", type: "year" },
  { key: "pathway", title: "What are you training for?", options: cgaProgramMatch.PATHWAYS },
  { key: "sport", title: "What sport do you train for?", why: "Choose no specific sport if you train for everyday life.", options: cgaProgramMatch.SPORTS },
  { key: "experience", title: "How much strength training have you done?", options: [
    ["new", "New to it", "Little or no lifting experience"], ["returning", "Returning", "I used to train and am getting back to it"],
    ["intermediate", "Consistent", "I’ve trained regularly for a year or more"], ["advanced", "Experienced", "Several years of structured barbell training"]] },
  { key: "goals", title: "What matters most right now?", note: "Choose up to three.", multi: 3, options: [
    ["strength", "Get stronger"], ["health", "Health & longevity"], ["everyday", "Everyday & family strength"], ["fat_loss", "Lose fat"],
    ["muscle", "Build muscle"], ["conditioning", "Fitness & conditioning"], ["sport", "Sport performance"], ["speed", "Speed, agility & explosiveness"]] },
  { key: "equipment", title: "Where will you train?", options: [
    ["full_gym", "A full gym", "Barbells, racks, dumbbells, machines"], ["home_gym", "A home gym", "Barbell and rack, some dumbbells"],
    ["dumbbells", "Dumbbells or kettlebells", "No barbell"], ["minimal", "Minimal equipment", "Bands and bodyweight"]] },
  { key: "daysPerWeek", title: "How many days a week can you train?", options: [[2, "2 days"], [3, "3 days"], [4, "4 days"], [5, "5 days"], [6, "6 days"]] },
  { key: "minutes", title: "How long can a session be?", options: [[20, "About 20 minutes"], [30, "About 30 minutes"], [45, "About 45 minutes"], [60, "An hour or more"]] },
  { key: "limitations", title: "Anything we should work around?", note: "Choose all that apply. This shapes exercise choices — it isn’t a diagnosis.", multi: 5, exclusive: "none", options: [
    ["none", "Nothing right now"], ["lower_back", "Lower back"], ["knee", "Knee"], ["shoulder", "Shoulder"], ["hip", "Hip"], ["other", "Something else"]] },
  { key: "jobTier", title: "How physical is your work or daily life?", options: [
    [1, "Mostly seated", "Desk work, driving"], [2, "On my feet", "Standing, walking, some lifting"], [3, "Physically demanding", "Manual labor, long shifts, caregiving"]] },
  { key: "sleepHours", title: "How much do you usually sleep?", options: [[5, "Under 6 hours"], [6.5, "6–7 hours"], [7.5, "7–8 hours"], [8.5, "More than 8 hours"]] },
  { key: "stress", title: "How is your stress lately?", options: [["low", "Low"], ["moderate", "Moderate"], ["high", "High"]] },
  { key: "readiness", title: "How do you feel today?", why: "1 is run down, 10 is ready for anything.", type: "scale" }
];
function assessment(step = 0) {
  S.step = step;
  const q = QUESTIONS[step];
  const value = S.answers[q.key];
  const selected = v => q.multi ? (value ?? []).includes(v) : value === v;
  let body;
  if (q.type === "year") {
    body = `<div class="card"><label>Birth year (for age)<input id="answer" type="number" inputmode="numeric" min="1900" max="${year}" value="${esc(value ?? "")}" placeholder="e.g. 1988"></label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <label>Height (ft)<input id="height-ft" type="number" inputmode="numeric" min="3" max="7" value="${S.answers.heightCm ? Math.floor(Math.round(S.answers.heightCm/2.54)/12) : ""}" placeholder="Optional"></label>
        <label>Height (in)<input id="height-in" type="number" inputmode="numeric" min="0" max="11" value="${S.answers.heightCm ? Math.round(S.answers.heightCm/2.54)%12 : ""}" placeholder="Optional"></label>
      </div>
      <label>Weight (lb)<input id="weight-lb" type="number" inputmode="decimal" min="66" max="662" value="${S.answers.weightKg ? Math.round(S.answers.weightKg/0.45359237) : ""}" placeholder="Optional"></label>
      </div>`;
  } else if (q.type === "scale") {
    body = `<div class="choices" style="grid-template-columns:repeat(5,1fr)">${Array.from({ length: 10 }, (_, i) => i + 1).map(n =>
      `<button class="choice" style="justify-content:center" data-pick="${n}" aria-pressed="${selected(n)}">${n}</button>`).join("")}</div>`;
  } else {
    body = `<div class="choices">${q.options.map(([v, label, sub]) =>
      `<button class="choice" data-pick='${JSON.stringify(v)}' aria-pressed="${selected(v)}"><span>${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ""}</span></button>`).join("")}</div>`;
  }
  show(`<button class="back" data-step="${step - 1}">‹ ${step ? "Back" : "Profile"}</button>
  <div class="progress" aria-hidden="true"><span style="width:${Math.round((step + 1) / QUESTIONS.length * 100)}%"></span></div>
  <p class="eyebrow">Your assessment · ${step + 1} of ${QUESTIONS.length}</p>
  <h1 tabindex="-1">${esc(q.title)}</h1>
  ${q.why ? `<p>${esc(q.why)}</p>` : ""}${q.note ? `<p>${esc(q.note)}</p>` : ""}
  ${body}
  <div class="spacer"></div>
  <p class="error" id="q-error" role="alert"></p>
  <button class="button" id="next">${step === QUESTIONS.length - 1 ? "See my program" : "Continue"}</button>`);
}
function pick(raw) {
  const q = QUESTIONS[S.step];
  const v = JSON.parse(raw);
  if (q.multi) {
    let list = S.answers[q.key] ?? [];
    if (v === q.exclusive) list = [v];
    else {
      list = list.filter(x => x !== q.exclusive);
      list = list.includes(v) ? list.filter(x => x !== v) : list.length < q.multi ? [...list, v] : list;
    }
    S.answers[q.key] = list;
    assessment(S.step);
  } else {
    S.answers[q.key] = v;
    assessment(S.step);
  }
}
async function nextQuestion() {
  const q = QUESTIONS[S.step];
  if (q.type === "year") {
    const num = id => { const v = document.getElementById(id).value; return v === "" ? null : Number(v); };
    const birthYear = num("answer"), ft = num("height-ft"), inch = num("height-in"), lb = num("weight-lb");
    const heightCm = ft == null ? null : Math.round((ft*12+(inch ?? 0))*2.54*10)/10;
    const weightKg = lb == null ? null : Math.round(lb*0.45359237*10)/10;
    if ((ft == null && inch != null) || (ft != null && (!Number.isInteger(ft) || ft < 3 || ft > 7)) ||
        (inch != null && (!Number.isInteger(inch) || inch < 0 || inch > 11)) ||
        (heightCm != null && !(heightCm >= 120 && heightCm <= 230)) || (weightKg != null && !(weightKg >= 30 && weightKg <= 300))) {
      document.getElementById("q-error").textContent = "Check your height and weight, or leave them blank."; return;
    }
    Object.assign(S.answers,{birthYear,heightCm,weightKg,units:"imperial"});
  }
  if (q.key === "sport" && S.answers.pathway === "sport" && S.answers.sport === "none") {
    document.getElementById("q-error").textContent = "Choose your sport or all-around athlete."; return;
  }
  const v = S.answers[q.key];
  const missing = v === undefined || v === null || (Array.isArray(v) && !v.length) || (q.type === "year" && !(v >= 1900 && v <= year));
  if (missing) { document.getElementById("q-error").textContent = q.type === "year" ? "Enter a valid birth year." : "Choose an answer to continue."; return; }
  if (S.step < QUESTIONS.length - 1) { assessment(S.step + 1); return; }
  const local = cgaProgramMatch.validate(S.answers);
  if (!local.ok) { document.getElementById("q-error").textContent = local.error; return; }
  document.getElementById("next").disabled = true;
  try {
    S.result = await api("/api/app/assessment", { method: "POST", body: { answers: S.answers } });
    await refreshMe();
    recommendation();
  } catch (error) {
    document.getElementById("q-error").textContent = error.message;
    document.getElementById("next").disabled = false;
  }
}
function recommendation() {
  const r = S.result ?? S.me?.assessment;
  if (r?.underage) {
    show(`<p class="eyebrow">Your assessment</p><h1 tabindex="-1">Adults only, for now</h1>
    ${r.reasons.map(x => `<p>${esc(x)}</p>`).join("")}
    <div class="spacer"></div><button class="button secondary" data-go="profile">Go to Profile</button>`);
    return;
  }
  const entitled = S.me?.membership?.entitled;
  show(`<p class="eyebrow">Step 3 of 3 · Your program</p>
  <div class="card"><p class="eyebrow">Recommended for you</p><h1 tabindex="-1">${esc(r.name)}</h1>
  <p class="lede">${esc(r.summary)}</p>
  ${cgaProgramMatch.DETAILS[r.program] ? `<p>${esc(cgaProgramMatch.DETAILS[r.program].week)} · ${esc(cgaProgramMatch.DETAILS[r.program].minutes)} · ${esc(cgaProgramMatch.DETAILS[r.program].equipment)}</p>` : ""}</div>
  <div class="card"><h2>Why it fits you</h2><ul class="reasons">${r.reasons.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>
  ${(r.alternatives ?? []).length ? `<div class="card"><h2>Your membership includes every program</h2><p style="margin:0 0 8px">Start here, and switch any time from “My programs.” Also a good fit for you:</p><ul class="reasons">${r.alternatives.map(id => cgaProgramMatch.PROGRAMS[id]).filter(Boolean).map(p => `<li><strong>${esc(p.name)}</strong> — ${esc(p.summary)}</li>`).join("")}</ul></div>` : ""}
  <div class="card"><h2>Before your first workout</h2><p style="margin:0">You’ll answer a short PAR-Q+ safety screening. Some answers keep effort capped until a CGA coach clears you — that’s by design. CGA Athletics is fitness programming and education, not medical care.</p></div>
  <div class="spacer"></div>
  <div class="stack">
    ${entitled ? '<button class="button" id="train">Start my first workout</button>' : '<button class="button" data-go="paywall">Start my membership</button>'}
    <button class="button quiet" data-go="profile">Go to Profile</button>
  </div>`);
}

// ---------- training handoff ----------
async function openTraining(next = "") {
  try {
    const { url } = await api("/api/app/handoff", { method: "POST" });
    window.location.href = url + (next ? "&next=" + encodeURIComponent(next) : "");
  } catch (error) { toast(error.message); }
}

// ---------- trial journey reminders (optional) ----------
async function offerTrialReminders() {
  const ln = native?.LocalNotifications;
  const m = S.me?.membership;
  if (!ln || !m?.trial || await prefGet("cga.reminders.asked")) return;
  await prefSet("cga.reminders.asked", "1");
  if (!window.confirm("Would you like three short reminders during your free week (training tips, a check-in, and a heads-up before your trial ends)? You can turn them off in Profile.")) return;
  await setTrialReminders(true);
}
async function setTrialReminders(on) {
  const ln = native?.LocalNotifications;
  if (!ln) return false;
  await ln.cancel({ notifications: [{ id: 7102 }, { id: 7104 }, { id: 7106 }] }).catch(() => {});
  if (!on) { await prefSet("cga.reminders", "off"); return true; }
  const permission = await ln.requestPermissions();
  if (permission.display !== "granted") { await prefSet("cga.reminders", "off"); toast("Notifications are off for CGA Athletics in iPhone Settings."); return false; }
  const ends = new Date(S.me?.membership?.expiresAt ?? Date.now() + 7 * 86400000);
  const at = (daysBeforeEnd, hour) => { const d = new Date(ends.getTime() - daysBeforeEnd * 86400000); d.setHours(hour, 0, 0, 0); return d; };
  const price = S.product?.displayPrice ?? "the monthly price";
  const list = [
    { id: 7102, title: "Recovery is training too", body: "Day 2: sleep, food and easy movement drive your progress. Your program adapts on harder days — no need to train every day.", schedule: { at: at(5, 18) } },
    { id: 7104, title: "How is your program feeling?", body: "A quick CGA Coach check-in helps your training adapt to you.", schedule: { at: at(3, 18) } },
    { id: 7106, title: "Your free week ends tomorrow", body: `Your membership then renews at ${price}/month unless you cancel in Settings › Subscriptions. Thanks for training with us.`, schedule: { at: at(1, 12) } }
  ].filter(n => n.schedule.at.getTime() > Date.now());
  if (list.length) await ln.schedule({ notifications: list });
  await prefSet("cga.reminders", "on");
  return true;
}
function trialJourney(m) {
  if (!m?.trial || !m.expiresAt) return "";
  const daysLeft = Math.max(0, Math.ceil((new Date(m.expiresAt) - Date.now()) / 86400000));
  const day = Math.min(7, Math.max(1, 8 - daysLeft));
  const done = S.me?.completedWorkouts ?? 0;
  const stage = [
    "Complete your assessment and your first workout.",
    "Learn the why: open Technique & coaching on any exercise, and log how hard each set felt (RPE).",
    "Keep training on your own schedule — your plan doesn’t need daily workouts.",
    "Do the daily readiness check-in: it scales the session to how you feel.",
    "Your recommendations now adapt to the effort you’ve logged.",
    `Progress check: ${done} workout${done === 1 ? "" : "s"} finished. Your trial ends ${fmtDate(m.expiresAt)}; renewal is ${m.autoRenew ? "on" : "off"}.`,
    `Your first week: ${done} workout${done === 1 ? "" : "s"} finished. Membership continues monthly unless you cancel in Manage Subscription.`
  ][day - 1];
  return `<div class="card"><p class="eyebrow" style="margin:0 0 6px">Free week · day ${day} of 7</p><p style="margin:0;color:var(--ink)">${esc(stage)}</p></div>`;
}

// ---------- profile ----------
async function profile() {
  show(`<p class="eyebrow">Loading…</p>`);
  try { await refreshMe(); } catch (error) { if (!S.token) return welcome(); toast(error.message); }
  const me = S.me;
  if (!me) return welcome();
  const m = me.membership;
  const line = membershipLine(m);
  const reminders = (await prefGet("cga.reminders")) === "on";
  const a = me.assessment;
  show(`<div class="row"><p class="eyebrow" style="margin:0">CGA Athletics</p><img class="logo" style="width:40px;height:40px" src="logo.jpg" alt=""></div>
  <h1 tabindex="-1" style="margin-top:8px">Hi, ${esc(me.account.name)}</h1>
  <div class="stack">
    <div class="card">
      <div class="row"><h2 style="margin:0">Membership</h2>${line.pill}</div>
      <p style="margin:8px 0 0">${esc(line.text)}</p>
      ${m.entitled || me.account.underage ? "" : '<button class="button" style="margin-top:12px" data-go="paywall-profile">' + (m.state === "none" ? "Start my membership" : "Reactivate membership") + "</button>"}
    </div>
    ${trialJourney(m)}
    <div class="card">
      <h2>${a?.name ? esc(a.name) : "Your program"}</h2>
      <p>${a?.summary ? esc(a.summary) : "Answer a few questions and we’ll match you to the right CGA program."}</p>
      ${a && !a.underage && m.entitled ? '<button class="button" id="train">Open training</button>' : ""}
      ${!a ? '<button class="button" data-step="0">Start my assessment</button>' : ""}
      ${a && !a.underage && !m.entitled ? '<button class="button secondary" id="record">View my training history</button>' : ""}
    </div>
    ${me.recovery && !me.recovery.hasCodes ? `<div class="card"><p class="eyebrow" style="margin:0 0 6px">ACCOUNT RECOVERY</p><p style="margin:0 0 10px">Create one-time recovery codes so you can set a new password if you forget it. Without codes, contact Support for a verified reset.</p><button class="button secondary" id="recovery-create">Create recovery codes</button></div>` : ""}
    <div class="menu">
      <button id="recovery-codes"><span>Recovery codes<small>${me.recovery?.hasCodes ? `${me.recovery.count} code${me.recovery.count === 1 ? "" : "s"} ready` : "Create one-time codes"}</small></span><span class="chev">›</span></button>
      ${a ? '<button data-step="0"><span>Retake assessment<small>Update your goals, schedule or equipment</small></span><span class="chev">›</span></button>' : ""}
      ${me.webBilling?.hasSubscription || m.provider === "web" ? `<button id="web-portal"><span>Manage web membership<small>Change or cancel securely through Stripe</small></span><span class="chev">›</span></button>
      ${m.canCancel ? `<button id="web-cancel"><span>Cancel web membership<small>${webCancelStopsNow(m) ? "Stop any future billing" : "Stay active until the period ends"}</small></span><span class="chev">›</span></button>` : ""}` : ""}
      ${m.provider === "web" ? "" : '<button id="manage"><span>Manage Subscription<small>Change or cancel through Apple</small></span><span class="chev">›</span></button>'}
      ${me.account.underage ? "" : '<button id="restore"><span>Restore Purchases</span><span class="chev">›</span></button>'}
      <button id="rate"><span>⭐ Rate CGA Athletics<small>Help us improve the training experience.</small></span><span class="chev">›</span></button>
      ${native?.LocalNotifications ? `<label class="switch" style="min-height:54px;padding:10px 16px;background:var(--surface);color:var(--ink);font-size:16px">Free-week reminders<input type="checkbox" id="reminders" ${reminders ? "checked" : ""}></label>` : ""}
    </div>
    <div class="menu">
      <a href="${LINKS.support}" target="_blank" rel="noopener"><span>Support</span><span class="chev">›</span></a>
      <a href="${LINKS.subscription}" target="_blank" rel="noopener"><span>Subscription terms</span><span class="chev">›</span></a>
      <a href="${LINKS.privacy}" target="_blank" rel="noopener"><span>Privacy Policy</span><span class="chev">›</span></a>
      <a href="${LINKS.terms}" target="_blank" rel="noopener"><span>Terms of Use</span><span class="chev">›</span></a>
    </div>
    <button class="button secondary" id="signout">Sign out</button>
    <button class="button danger" data-go="delete">Delete account</button>
    <p class="fine">Signed in as ${esc(me.account.email ?? "")}</p>
  </div>`);
}
function recoveryCodesScreen(codes, expiresAt) {
  show(`<button class="back" data-go="profile">‹ Profile</button>
  <h1 tabindex="-1">Your recovery codes</h1>
  <p><strong>Save these codes now.</strong> They are shown once and each works once. Use one on the sign-in screen or at <a href="${LINKS.recover}" target="_blank" rel="noopener">${LINKS.recover}</a> to set a new password and sign out older sessions.</p>
  <div class="card"><pre style="margin:0;white-space:pre-wrap;font-size:1.1rem;letter-spacing:.06em">${codes.map(esc).join("\n")}</pre></div>
  <p class="fine">Expires ${esc(fmtDate(expiresAt))}. Creating new codes replaces any older unused codes.</p>
  <button class="button secondary" data-go="profile">I saved my codes</button>`);
}
async function createRecoveryCodes() {
  if (S.me?.recovery?.hasCodes && !window.confirm("Replace your saved recovery codes? Older unused codes will stop working.")) return;
  const password = window.prompt("Enter your password to create new recovery codes.");
  if (!password) return;
  try {
    const result = await api("/api/app/recovery-codes", { method: "POST", body: { password } });
    await refreshMe();
    recoveryCodesScreen(result.codes, result.expiresAt);
  } catch (error) { toast(error.message); }
}
function deleteScreen(error = "") {
  show(`<button class="back" data-go="profile">‹ Profile</button>
  <h1 tabindex="-1">Delete your account</h1>
  <p>This permanently deletes your CGA account, assessment, workout history, readiness check-ins and feedback. It can’t be undone.</p>
  ${S.me?.webBilling?.hasSubscription ? '<div class="card brand"><p style="margin:0;color:var(--ink)"><strong>Your web membership is cancelled before your account is deleted.</strong> If Stripe cannot confirm the cancellation, nothing is deleted and you will be told.</p></div>' : ''}
  <div class="card brand"><p style="margin:0;color:var(--ink)"><strong>Deleting your account does not cancel your Apple subscription.</strong> To stop being charged, cancel it in Manage Subscription first.</p>
  <button class="button secondary" style="margin-top:12px" id="manage">Manage Subscription</button></div>
  <form class="stack" id="delete-form" style="margin-top:16px">
    <label>Enter your password to confirm<input name="password" type="password" autocomplete="current-password" required></label>
    ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ""}
    <button class="button danger" type="submit">Delete my account permanently</button>
  </form>`);
}
async function signOut(render = true) {
  S.token = null; S.me = null;
  await prefSet("cga.token", null);
  if (render) welcome();
}

// ---------- events ----------
app.addEventListener("click", async event => {
  const target = event.target.closest("button,a");
  if (!target) return;
  const go = target.dataset.go;
  if (target.dataset.pick !== undefined) return pick(target.dataset.pick);
  if (target.dataset.step !== undefined) { const n = Number(target.dataset.step); return n < 0 ? profile() : assessment(n); }
  if (go === "welcome") return welcome();
  if (go === "signup") return ageCheck();
  if (go === "signin") return signin();
  if (go === "profile") return profile();
  if (go === "paywall") return paywall();
  if (go === "paywall-profile") return paywall({ fromProfile: true });
  if (go === "delete") return deleteScreen();
  switch (target.id) {
    case "next": return nextQuestion();
    case "age-yes": return confirmAge();
    case "age-no": case "age-unsure": return ageIneligible();
    case "member-age-yes": return confirmMemberAge();
    case "buy": return buy();
    case "web-subscribe": return webSubscribe();
    case "web-portal": return webPortal();
    case "web-cancel": return webCancel();
    case "recovery-codes": case "recovery-create": return createRecoveryCodes();
    case "restore": return restore();
    case "train": return openTraining();
    case "record": return openTraining("record");
    case "signout": return signOut();
    case "manage":
      if (store) return store.manageSubscriptions().catch(() => openExternal("https://apps.apple.com/account/subscriptions"));
      return openExternal("https://apps.apple.com/account/subscriptions");
    case "rate":
      if (!store) return toast("Rate CGA Athletics from the App Store app.");
      return store.openReviewPage().catch(error => toast(error.message));
  }
});
app.addEventListener("change", async event => {
  if (event.target.id === "reminders") {
    const ok = await setTrialReminders(event.target.checked);
    if (!ok && event.target.checked) event.target.checked = false;
  }
});
app.addEventListener("submit", async event => {
  event.preventDefault();
  const form = Object.fromEntries(new FormData(event.target));
  const button = event.target.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    if (event.target.id === "signup-form") {
      const legalDocs = requiredLegalDocs();
      const legalAcceptances = legalDocs.filter(doc => form["legal-" + doc.kind] === "1")
        .map(doc => ({ kind: doc.kind, version: doc.version, contentSha256: doc.contentSha256, accepted: true }));
      const accountFields = { name: form.name, email: form.email, password: form.password };
      const session = await api("/api/app/register", { method: "POST", body: { ...accountFields, ageEligibilityToken: S.ageToken, legalAcceptances } });
      S.ageToken = null;
      S.legal = null;
      S.token = session.token; await prefSet("cga.token", S.token);
      await refreshMe();
      await paywall();
    } else if (event.target.id === "signin-form") {
      const session = await api("/api/app/login", { method: "POST", body: form });
      S.token = session.token; await prefSet("cga.token", S.token);
      await quietSync();
      await refreshMe();
      if (!S.me.membership.entitled) await paywall();
      else if (!S.me.assessment) assessment();
      else profile();
    } else if (event.target.id === "delete-form") {
      const result = await api("/api/app/delete", { method: "POST", body: form });
      await setTrialReminders(false).catch(() => {});
      // Clear the small client-side caches tied to the deleted account.
      await prefSet("cga.pendingTx", null).catch(() => {});
      await prefSet("cga.reminders", null).catch(() => {});
      await prefSet("cga.reminders.asked", null).catch(() => {});
      S.ageToken = null; S.me = null;
      await signOut(false);
      show(`<h1 tabindex="-1">Account deleted</h1><p>${esc(result.note)}</p><div class="spacer"></div>
        <button class="button secondary" id="manage">Manage Subscription</button><button class="button quiet" data-go="welcome">Done</button>`);
    }
  } catch (error) {
    if (event.target.id === "signup-form") {
      if (error.code === "AGE_ELIGIBILITY_REQUIRED") { S.ageToken = null; ageCheck("Your age check expired. Please answer again."); }
      else if (error.code === "LEGAL_ACCEPTANCE_REQUIRED") {
        // A version may have changed or the earlier read may have failed:
        // reload the current approved documents so the retry can accept them.
        try { S.legal = await api("/api/app/legal-acceptance"); } catch {}
        signup(error.message);
      } else signup(error.message);
    }
    else if (event.target.id === "signin-form") signin(error.message);
    else deleteScreen(error.message);
  }
});

// ---------- start ----------
(async function start() {
  store?.addListener?.("transactionUpdate", ({ jws }) => sendTransactions([jws]).then(() => S.me && location.hash === "#profile" && profile()).catch(() => {}));
  S.token = await prefGet("cga.token");
  if (!S.token) return welcome();
  quietSync();
  try { await refreshMe(); } catch { /* offline: Profile retries */ }
  if (!S.me) return welcome();
  if (location.hash === "#profile") { history.replaceState(null, "", location.pathname); return profile(); }
  if (S.me.account?.underage) return profile();
  if (S.me.membership.entitled && S.me.assessment && !S.me.assessment.underage) return profile();
  if (!S.me.membership.entitled && S.me.membership.state === "none") return paywall();
  if (!S.me.assessment) return assessment();
  return profile();
})();
