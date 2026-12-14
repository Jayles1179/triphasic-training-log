# Triphasic Training Log — migration runbook (ChatGPT Sites → Cloudflare)

Status: the code side is **built and fully tested locally** (PIN gate, sign-in
page, deploy scaffolding). What remains is the sequence below — mostly short
steps only Jason can do, because they involve his Cloudflare/GitHub accounts
and his secrets. Ren never sees the PIN, the session secret, or the
Cloudflare token.

How it works after the move: a private GitHub repo holds the source;
Cloudflare's own Git connection (Workers Builds) watches `main` and builds
and deploys the Worker automatically on every push. The journal lives in a
Cloudflare D1 database. The ChatGPT login is replaced by a PIN gate: the
Worker serves a `/signin` page; the right PIN sets a 180-day HttpOnly
session cookie (an HMAC of the account id `jason` under a server-side
secret). Static JS/CSS are served without auth (they contain no personal
data), exactly as on Sites; `/` and `/api/journal` require the cookie.

Deploy route changed on 2026-11-26: the original plan used a GitHub Actions
workflow, but the connector Ren uses cannot create repos or write
`.github/workflows/*` files (GitHub reserves those for the account owner),
and placing the file through the phone editor mangled it. Cloudflare's Git
connection needs no workflow file and no GitHub repo secrets, so it
replaced the Actions route with Jason's approval.

**Update 2026-12-14 — one deployer.** Deploys now go only through the GitHub
"Deploy Triphasic Training Log" workflow (`.github/workflows/deploy.yml`),
which runs the full test slate, deploys, then checks the live site. Cloudflare's
Git connection (Workers Builds) was disconnected: it deployed `main` with no
tests — on 2026-12-09 it shipped a commit whose GitHub tests had failed — and
its pull-request builds failed on every PR. The Cloudflare-Git description
above is history.

## Remaining steps, in order

1. **DONE — D1 database created (Jason, 2026-11-26).**
   The database `triphasic-training-log` exists in Jason's Cloudflare
   account (account ID `3d564e482a52b1df95d8f2593d43c428`). Its database ID
   is `eb3b7aa7-9719-4dc7-822f-4fbd6b17a0a9` — an identifier, safe to share
   (it is not a credential) — and it is filled into the repo-root
   `wrangler.toml`. Still to do under this step: apply the schema once:
   `npx wrangler d1 execute triphasic-training-log --remote --file production-source/drizzle/0000_training_logs.sql`
   (run from the repo root, or paste the SQL into the D1 console).

2. **DONE — repo created and populated (2026-11-26).** The private repo
   `Jayles1179/triphasic-training-log` holds this tree (Ren pushed 32 files,
   commit `9a3c91a`, after Jason created the repo and added it to the
   connector app's repository access). Known junk: the phone editor created
   folders instead of the workflow file — a directory chain under
   `.github/workflows/deploy.yml/…` exists in the repo. It is inert (no
   workflow file exists, so nothing runs from it); delete it from a laptop
   when convenient. The Actions workflow itself is **abandoned** — see the
   deploy-route note above; the `deploy.yml` copy in this tree is kept only
   as a record of the test loop the CI would have run (the same checks run
   locally before every push).

3. **Connect the repo in Cloudflare (Jason, with Ren guiding).**
   Cloudflare dashboard → Workers & Pages → Create → Import from Git →
   connect GitHub and select `triphasic-training-log`. Settings:
   - Worker name: `triphasic-training-log`
   - Production branch: `main`
   - Root directory: `/`
   - Build command: `node production-source/scripts/build.mjs`
   - Deploy command: `npx wrangler deploy` (reads the repo-root
     `wrangler.toml`, including the D1 binding)
   After this, every push to `main` builds and deploys on its own. No
   GitHub repo secrets are needed on this route.

4. **Jason: export the journal JSON from the Sites project.** In the ChatGPT
   Sites project, ask ChatGPT to dump the `training_logs` row's `data` column
   as a JSON file and download it, then send the file to Ren. This is the one
   and only copy of the training history in transit — keep the downloaded
   file until the import is verified.

5. **Import (Ren prepares, Jason pastes, with his go-ahead).** Ren turns
   the exported JSON into a single `INSERT` statement (a `.sql` file) that
   stores it in D1 under `user_id = 'jason'`; Jason runs it in the D1
   console (database → Console) — or from a laptop if the file is large.
   Verification is byte-for-byte: the imported D1 value must equal the
   exported JSON exactly, and the app on the new host must render the full
   history.

6. **Jason: set the Worker secrets in Cloudflare.** After the first deploy,
   in the Cloudflare dashboard → Workers & Pages → `triphasic-training-log` →
   Settings → Variables and Secrets, add two **Secret** entries:
   - `APP_PIN` — the PIN Jason will type to sign in (his choice; never sent
     through chat).
   - `SESSION_SECRET` — a long random string (e.g. 32+ characters from a
     password generator). Changing it later signs out every device.
   Until both are set the gate fails closed: everyone, including Jason, gets
   the sign-in page / 401s. First sign-in on each device happens once; the
   cookie lasts 180 days.

7. **Phone check (Jason).** Open the new `*.workers.dev` URL (or the custom
   domain if one is attached later) on the iPhone, sign in with the PIN,
   confirm the history renders, log one test set and confirm it syncs
   ("Log synced"), re-add the home-screen icon for the new URL, and run the
   Apple Health handoff once (the handoff is in-app code and unchanged).

## Fallback — read before publishing anything to Sites again

The ChatGPT Sites version stays live and untouched as the fallback until the
phone check passes. Note that the source tree has changed identity providers:
`worker/index.mjs` no longer reads the `oai-authenticated-user-id` header.
**Publishing this tree to Sites as-is would lock the journal** (Sites does
not set `APP_PIN`/`SESSION_SECRET`, and the gate fails closed). To publish to
Sites again, first restore the pre-migration worker — snapshotted verbatim at
`~/workspace/triphasic-app/backups/worker-index-sites-v21.mjs` — as
`worker/index.mjs` and rebuild. Its `journal()` and validators are identical
to the gated worker's; only the identity source differs. The front end works
on either host unchanged:
journal fetches are same-origin, and the only front-end change is a redirect
to `/signin` if a journal fetch ever returns 401.

## Notes

- Cost: $0 — Workers and D1 free tiers cover a single-user app many times over.
- Ren's verification after each deploy is structural only (page loads, gate
  behaves, assets serve). Journal data stays behind Jason's PIN; Ren never
  holds the PIN or the session secret.
- The local test loop runs the real gate: `local-preview.mjs` takes throwaway
  `APP_PIN`/`SESSION_SECRET` values, and `journal-smoke.mjs` signs in through
  the real `/signin` flow before exercising the journal.
