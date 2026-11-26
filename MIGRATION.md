# Triphasic Training Log — migration runbook (ChatGPT Sites → Cloudflare)

Status: the code side is **built and fully tested locally** (PIN gate, sign-in
page, deploy scaffolding). What remains is the sequence below — mostly short
steps only Jason can do, because they involve his Cloudflare/GitHub accounts
and his secrets. Ren never sees the PIN, the session secret, or the
Cloudflare token.

How it works after the move: a private GitHub repo holds the source; merging
to `main` runs the test loop and deploys the Worker to Cloudflare
automatically (the Options Desk pattern). The journal lives in a Cloudflare
D1 database. The ChatGPT login is replaced by a PIN gate: the Worker serves a
`/signin` page; the right PIN sets a 180-day HttpOnly session cookie (an HMAC
of the account id `jason` under a server-side secret). Static JS/CSS are
served without auth (they contain no personal data), exactly as on Sites;
`/` and `/api/journal` require the cookie.

## Remaining steps, in order

1. **DONE — D1 database created (Jason, 2026-11-26).**
   The database `triphasic-training-log` exists in Jason's Cloudflare
   account (account ID `3d564e482a52b1df95d8f2593d43c428`). Its database ID
   is `eb3b7aa7-9719-4dc7-822f-4fbd6b17a0a9` — an identifier, safe to share
   (it is not a credential) — and it is filled into the repo-root
   `wrangler.toml`. Still to do under this step: apply the schema once:
   `npx wrangler d1 execute triphasic-training-log --remote --file production-source/drizzle/0000_training_logs.sql`
   (run from the repo root, or paste the SQL into the D1 console).

2. **Repo creation.** A new **private** GitHub repo with the layout of this
   tree: `production-source/`, `test-harness/`, `local-preview.mjs`, and
   `journal-smoke.mjs` side by side, `wrangler.toml` at the root, and the
   deploy workflow already in place at `.github/workflows/deploy.yml`.
   (Ren has prepared the tree; repo creation itself may need Jason,
   depending on connector permissions.)

3. **Jason: add the two repo secrets.** Repo → Settings → Secrets and
   variables → Actions → New repository secret:
   - `CLOUDFLARE_API_TOKEN` — a Cloudflare API token with Workers Scripts and
     D1 edit permissions for his account.
   - `CLOUDFLARE_ACCOUNT_ID` — his Cloudflare account ID:
     `3d564e482a52b1df95d8f2593d43c428`.
   After this, merges to `main` deploy on their own.

4. **Jason: export the journal JSON from the Sites project.** In the ChatGPT
   Sites project, ask ChatGPT to dump the `training_logs` row's `data` column
   as a JSON file and download it, then send the file to Ren. This is the one
   and only copy of the training history in transit — keep the downloaded
   file until the import is verified.

5. **Import job (Ren, with Jason's go-ahead).** The exported JSON is placed
   on a throwaway branch and a one-time workflow inserts it into D1 under
   `user_id = 'jason'`; the branch is deleted immediately after. Verification
   is byte-for-byte: the imported D1 value must equal the exported JSON
   exactly, and the app on the new host must render the full history.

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
