# Self-service rights and incident readiness verification (Issue #294, Batch D)

Status: engineering verification and checklist only, redacted. No member data,
credentials, production mutations or legal conclusions are included. Pending
owner/counsel decisions are listed explicitly. No production D1 change, app
permission change, pricing change or governance change was made.

Date: 2026-12-28. Related records: #236 (Security Shield), #205 (growth
attribution), #269 (public catalog/joining/identity), #216 (risk acknowledgment),
#294 (this privacy work). No overlapping implementation was added in #205/#236/
#269 lanes; this batch only verifies existing behavior and records gaps.

## 1. Supported account types (synthetic families)

| Account type | Created by | Sign-in | Training surface | Self-service app deletion | Support-mediated deletion |
|---|---|---|---|---|---|
| App account (`source='app'`) | iOS signup after adult eligibility (`/api/app/register`) | Email + password (Bearer token), also session cookie | Native app + shared training web engine | Yes: Profile → Delete account, password confirmed; atomic/resumable server deletion (Batch B) | Fallback documented on `/delete-account` |
| Coach-issued member (`source='coach'`) | Owner `/members` create form (adult checked) with generated PIN | PIN at `/signin` (web/PWA) | Web/PWA training shell | **No in-app path** (no `app_logins` password); `/api/app/delete` refuses 401 | Yes: privacy/delete page and `/support` ask for a request from the account email |
| Legacy member account | Historical PIN member | PIN at `/signin` or app handoff | Web/PWA training shell | Same as coach-issued member | Yes |
| Owner/fixed account (`APP_PIN`) | Deployment environment / owner setup | Owner PIN/session | Owner/station + member templates | Not a member account; not eligible for member self-delete | Owner-controlled |

## 2. Rights verification (code + local synthetic checks)

| Right | App account | Coach-issued / PWA member | Evidence |
|---|---|---|---|
| Access | Account name/email, assessment, program, membership, workouts, readiness, feedback/support via app and training shell | Same training data via web/PWA shell; `/api/app/me` works with the session cookie | `appMe`, training shell, `test-harness/legal-acceptance-294.test.mjs`, `app-membership.check.mjs`, `two-account-isolation-236.test.mjs` |
| Correct | Profile edit, journal edit, readiness/screening updates | Profile ("About you") and journal edits in web shell | Existing web journal/profile endpoints and suites |
| Copy / export | Journal CSV export from training shell ("Export journal CSV"); full copy on request through Support | Same journal CSV + Support copy request | `web/app.js` `exportCSV`; `docs/privacy/DATA_INVENTORY_294.md` gap 4 (CSV is journal-only, not a complete export) |
| Delete | Self-service in native Profile with password; server deletes all member rows, tracker rows, risk/legal records; versioned Strava revoke job verified/expired; resumable/atomic | **Support-mediated only**; `POST /api/app/delete` returns 401 because there is no password login row; public `/delete-account` and `/support` explain the request path | `worker/membership.mjs` `appDeleteAccount`; `test-harness/tracker-hub.test.mjs` deletion cases; Batch D runtime test |
| Appeal / support | `/support` and `/api/app/support`; signed-in requests store `user_id`, deleted with the account | `/support` public form (or signed-in `/api/app/support`) stores a request; anonymous requests have `user_id = NULL` | `worker/app-pages.mjs`, `worker/membership.mjs`; Batch D runtime test |
| Choices / opt-out | GPC/DNT suppress campaign cookie; optional feedback; tracker disconnect; Apple subscription managed in App Store | Same web choices; campaign cookie respects GPC/DNT and EEA/UK/CH region skip | `worker/app-pages.mjs`; `attribution.check.mjs` 58 checks passed locally (includes deletion removing attribution link, aggregate counts staying unlinked) |
| Account isolation | Separate account/session/journal context | Separate PIN session/journal context; owner-only routes fail closed | #236 two-account isolation tests passed earlier; `program-switch-isolation-259.test.mjs`; untouched by this batch |

### Batch D runtime findings (synthetic, in-memory D1)

1. App account: support request links to `user_id`; a public support request
   whose normalized contact matches the account email is also removed on delete
   (Batch C fix). Wrong deletion password is refused 401; correct password
   returns `deleted:true` with the Apple subscription warning and
   `stravaRevocation:"none"` when no tracker connects; old token and sign-in are
   dead; account, login, legal/risk rows and matching support requests are gone.
   Verified by the Batch D test.
2. Coach-issued PIN member: created with adult confirmation; can sign in and
   read the shell and journal; `/api/app/delete` with the valid cookie returns
   401 (no app login, no deletion in progress). `/delete-account` and `/support`
   are reachable and explain the support request path. This is documented as a
   reported gap, not represented as in-app self-service.
3. Anonymous public `/support` POST stores a support request with `user_id =
   NULL` and redirects to `/support?sent=1`. It has no account id; deletion of an
   app account removes it only when its trimmed contact matches the account
   email (case-insensitive). A message using another contact cannot be linked
   automatically and remains; owner must match, verify ownership and handle it
   (inventory gap 15).

### Gaps and recommendations (do not overstate self-service)

- **GAP-1 (PENDING owner):** coach-issued and PWA-only member accounts have no
  in-app self-service deletion; they rely on the documented support request
  path. Adding a web/PWA deletion flow needs an owner decision on re-
  authentication (PIN re-entry vs. confirmation phrase), UX placement and lane
  coordination with #269/#296; it was not added in #294 to avoid unapproved auth
  or public-surface changes.
- **GAP-2 (PENDING owner):** support-mediated copy/delete needs a written
  owner procedure: verify requester ownership from the account email, respond
  within a stated period, delete linked rows, and handle/anonymize unlinked
  `support_requests` rows after closure. No automated identity verification
  exists on the public support form.
- **GAP-3:** journal CSV is not a complete data export; complete copies remain
  support-mediated. Do not relabel CSV as full export without adding the
  remaining categories.
- **GAP-4:** owner/fixed accounts are outside member self-service deletion by
  design; owner controls their lifecycle. Confirm this matches the public
  wording when counsel updates privacy text.

## 3. Incident readiness — integration with Security Shield #236

The #236 acceptance checklist requires containment, revoke/rotate compromised
credentials with authorization, redacted evidence preservation, rollback to a
known-good release, restore of tested backups and assessment of notification
obligations. This section records the privacy-specific checklist and honest
gaps; it does not grant any permission to change secrets, permissions or
production data. Secret rotation, permission changes and destructive restores
need explicit owner authorization.

### Existing controls verified (code/tests)

- Security headers/CSP/HSTS/COOP/CORP/Permissions-Policy defined in
  `worker/index.mjs` `SECURITY_HEADERS`; #236 verification script
  `ops/verify-security-shield-236.mjs` covers live headers/security.txt/robots/
  no-sourcemap and repo checks (previous live run 31 PASS / 0 FAIL recorded on
  #236).
- Auth protections: `/signin` Origin / `Sec-Fetch-Site` CSRF checks; app
  register per-IP rate limit; sign-in lockout with 24-hour row cleanup;
  PBKDF2 password hashing; signed HttpOnly session cookies; Bearer tokens only
  over HTTPS/native; private API responses `no-store`; owner-only routes fail
  closed; two-account isolation tests merged (#236); audit gate in deploy
  workflow; pinned Actions/workflows (#236 patch 03 lane; #289).
- Token protection: Strava access/refresh tokens encrypted AES-GCM with a key
  derived from `SESSION_SECRET`; deletion moves only an encrypted refresh token
  into `strava_revocations` (30-day retry) with no user/athlete/fitness data;
  Strava summaries expire in 6 days (disclosed ≤7 days); campaign token is
  opaque random, hashed, opt-out/region-aware, deleted with the account; Apple
  transactions verified server-side against Apple root; no analytics/ad SDKs.
- Privacy/legal records: risk and legal acceptance tables are member-scoped and
  deleted with the account; approved immutable document versions contain no
  member identifiers.
- Support/feedback: private written feedback sanitized, 90-day cap, deleted on
  account deletion; support requests linked to signed-in accounts deleted on
  deletion.

### Incident response checklist (privacy/data incident; adopt with #236)

1. **Detect and classify.** Source: owner report, #148 diagnostics, #236
   verification, provider notice, anomalous auth/registration/tracker logs.
   Record UTC time, reporter, affected host(s), account types, data categories
   from `docs/privacy/DATA_INVENTORY_294.md`, suspected cause and whether
   secrets, sessions, member data, health/tracker data, or payment records are
   involved. Do not paste member data, tokens, emails or credentials into
   GitHub issues; use counts, hashes and redacted identifiers.
2. **Contain (least disruption).** With owner authorization, disable affected
   account(s) or session(s), stop the affected deploy/feature path, and block
   the abuse vector. Preserve logs and current state before changes. Do not
   run destructive D1 commands or mass-delete member records.
3. **Revoke and rotate credentials (owner-authorized).** Rotate
   `SESSION_SECRET` (invalidates sessions, age tokens, Strava OAuth state and
   token encryption key — plan Strava reconnect/revoke impact), `APP_PIN`
   (owner sign-in), `STRAVA_CLIENT_SECRET` (with Strava dashboard revocation),
   Apple signing/notification keys and any Cloudflare API token. Revoke
   affected Strava tokens through the normal queue/provider revoke. Never put
   secrets in issues, commits, logs or chat; verify rotation via synthetic
   session/token checks. **PENDING owner:** verify Cloudflare account MFA,
   recovery codes and secret-rotation runbook; no permission change attempted.
4. **Preserve redacted evidence.** Keep a private owner-held timeline with
   commands/actions, affected row counts (no contents), release SHA/deploy run,
   relevant hashes and decisions. Public issues/comments contain only redacted
   summaries.
5. **Roll back known-good release.** Use the protected deploy workflow to
   redeploy the last verified `main` SHA (rollback anchors recorded on #236
   releases, e.g. `e6051345` for the earlier header patch; confirm current
   known-good SHA at incident time). D1 schema changes in this lane are
   additive; do not roll back schema destructively without owner review and a
   tested backup.
6. **Restore tested backups (PENDING owner).** D1 backup/Time Travel retention
   and restore procedure are not defined in the repo and have not been tested.
   Owner must confirm retention, authorize restore into an isolated environment,
   validate integrity/counts, and document the restore drill before relying on
   backups in an incident. No production restore was run here.
7. **Assess notification obligations (PENDING counsel).** Engineering provides
   facts: data categories, encryption status, affected jurisdictions/counts,
   containment time. Counsel decides whether and when notification is required
   (for example GDPR 72-hour controller notification where applicable, US state
   breach laws, contractual/Apple requirements) and approves any wording. No
   legal deadline or notification conclusion is asserted here. Current public
   privacy page has no incident-notification statement; wording is pending
   counsel.
8. **Eradicate and recover.** Fix root cause with tests, confirm synthetic and
   live health checks, re-enable only after owner authorization, monitor for
   recurrence, and document any member communications approved by counsel.
9. **Post-incident.** Update the data inventory/parity tests, add regression
   coverage, record redacted evidence on #294/#236 and Muse ledger, and review
   whether the incident reveals a policy/consent change needing versioned
   approval.
10. **Coordination.** Incident commander/owner decision log under #236;
    attribution facts under #205 (first-party campaign data, no health data;
    linked token deleted on account deletion, aggregate counts remain
    unlinked); public-surface/support contact consistency under #269; do not
    create parallel competing fixes in those lanes.

## 4. Pending owner and counsel items (report, do not conclude)

### Owner decisions/actions

- **PENDING owner — GAP-1:** decide whether to add web/PWA self-service account
  deletion for coach-issued/PIN members (with re-authentication UX) or keep and
  formalize support-mediated deletion. Coordinate with #269/#296 before edit.
- **PENDING owner — GAP-2:** written support procedure for copy/delete requests,
  identity verification, response times and cleanup of anonymous support rows.
- **PENDING owner — backups:** D1 backup/Time Travel retention, restore drill,
  and whether backups must be covered by deletion/privacy wording.
- **PENDING owner — credentials/MFA:** verify Cloudflare MFA/recovery and
  secret rotation steps; authorize any rotation or permission changes.
- **PENDING owner — #236 runbook adoption:** adopt this privacy checklist into
  the official #236 incident runbook and name an incident owner/backup.
- **PENDING owner — Apple labels:** App Store Connect privacy labels, age
  rating 18+, permissions/entitlements, Apple EULA choice (Batch C section 4).
- **PENDING owner — processor list:** confirm whether a business email provider
  processes support correspondence.
- **PENDING owner — support/export wording:** ensure support fulfills complete
  copies and journal CSV is not described as a complete export.

### Counsel decisions (no legal advice given here)

- **PENDING counsel — notification:** breach-notification applicability,
  deadlines and wording per jurisdiction (e.g. state breach laws, GDPR/UK
  GDPR, contractual/Apple requirements) and whether to publish an incident
  notification statement.
- **PENDING counsel — privacy/terms updates:** Strava OAuth/token/athlete id/
  webhook metadata/30-day revocation retry state, including the public
  `/delete-account` wording for the encrypted Strava token kept up to 30 days
  solely to finish revocation; YouTube embeds and first-party videos;
  processor/recipient list; backup retention; agreement mechanics/versioned
  acceptance; session duration (400-day sliding sessions, `SESSION_MAX_AGE =
  34560000`, inventory gap 13); legal entity and controller/processor/merchant
  roles; Apple transaction/notification ledger retention; children/age-gate
  wording; export scope wording.
- **PENDING counsel — rights handling:** support-mediated rights process,
  identity verification standard and response timelines.
- **PENDING counsel — applicability:** jurisdiction analysis (NY SHIELD,
  auto-renewal, FTC HBNR, COPPA, WA MHMDA, CCPA/CPRA, GDPR/UK GDPR) and
  whether security/incident commitments belong in terms or a DPA.
- **PENDING counsel — child data:** handling if a minor discloses data despite
  the adult-first gate and legacy holds.

## 5. Verification performed

- `test-harness/rights-incident-294.test.mjs` (Batch D synthetic runtime +
  static checklist checks).
- Re-ran `test-harness/attribution.check.mjs` (58 checks passed, references
  #205), `test-harness/app-membership.check.mjs` (112/112), and
  `test-harness/ios-app-flow.check.mjs` (38/38) on the Batch C code.
- Existing #236 suites remain the behavioral source for headers/CSRF/rate
  limits/two-account isolation; no duplicate implementation added.
