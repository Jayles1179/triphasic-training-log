# Triphasic Training Log

Jason's 17-week triphasic training log: a small web app — static front end in
`production-source/web/`, served by a Cloudflare Worker
(`production-source/worker/`) — with a PIN-gated training journal.

## Deploying

Merges to `main` auto-deploy to Cloudflare. The GitHub Actions workflow in
`.github/workflows/deploy.yml` runs the full test loop first (worker build,
the PIN-gate journal smoke test, and the five app checks in `test-harness/`),
then deploys the Worker with wrangler. See `MIGRATION.md` for the migration
runbook and the one-time setup steps.

## Data

The journal data does **not** live in this repo. It lives in a Cloudflare D1
database (`triphasic-training-log`, bound to the Worker as `DB`; schema in
`production-source/drizzle/`). The sign-in PIN and session secret are
Cloudflare Worker secrets — they are never stored in the repo.

## Operating policy

Read [PROJECT_RULES.txt](PROJECT_RULES.txt) before any work package. The master queue, production-proof standard and work-in-progress limit apply across repositories.
