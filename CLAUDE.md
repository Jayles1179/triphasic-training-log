# CGA Athletics (triphasic-training-log) — standing rules for Claude Code

The master task queue for CGA Athletics and the Options Desk/Bot is `TASK_QUEUE.md` in Jayles1179/options-bot. Its `PROJECT_RULES.txt` rules 11–14 apply here too.

## Definition of done — no exceptions (Jason, 2026-12-11; options-bot PROJECT_RULES.txt rule 14)

Implement → test the exact commit → merge → deploy → verify actual production functionality → close the issue → update the master queue and changelog.

- A passing test, a merge or a deploy alone never makes a task done.
- Production evidence for CGA is a successful **Deploy Triphasic Training Log** run on `main` for code that includes the change. Its "Verify deployed application assets" step checks the live site. Add any task-specific live check the task needs to that verification.
- Without that evidence the task stays `awaiting verification` in the master queue, with the exact reason and what will clear it. Move on to the next actionable task, and come back when the evidence exists. If verification fails, reopen the task for repair and retest.
- A CGA row in the master queue may read `done` only as `done — verified: https://github.com/Jayles1179/triphasic-training-log/actions/runs/<run id>`. The options-bot build rejects anything else, and its queue worker re-checks the cited run on every tick.
- Never close a tracking issue or mark a row done by hand without that evidence. Use "Refs #N" in pull requests, not "Closes"/"Fixes".
- Existing safety, security and $0-cost restrictions are unchanged. Already verified work is not rebuilt.

## Build before you run or test

The Worker bundle `production-source/dist/server/index.js` is build output and is not committed (a committed copy fell 376 lines behind the source). Run `node production-source/scripts/build.mjs` before `local-preview.mjs` or the test harness. `wrangler deploy` runs the same build itself (the `[build]` section in `wrangler.toml`), so the GitHub deploy always ships the current source.

## One deployer — GitHub only (2026-12-14)

Production deploys only through the GitHub **Deploy Triphasic Training Log** workflow: full tests, deploy, live asset check, authenticated readiness check. Cloudflare's Git builder (Workers Builds) is disconnected because it deployed untested code (2026-12-09, commit 2e18809 went live after the GitHub tests failed). Never reconnect Workers Builds or add another deploy path that skips the test gate. If a "Workers Builds" check ever appears on a commit again, treat it as a production-safety problem and tell Jason.

## Exercise demo videos — every exercise, every template (Jason, 2026-12-14)

Standing rule: tapping any exercise on any template opens a demonstration video. Render exercise names with `swapLink(exercise)` / `exerciseVideoLink(name)` (and `howToHTML` where the name sits inside a button) from `web/exercise-videos.js` — never as plain text. A new template must be added to the member station (`MEMBER_PROGRAMS`), which puts it under `test-harness/exercise-videos.check.mjs`; that suite must stay green. Every exercise is pinned to ONE first-party original animated demonstration in `cgaOriginalDemos`, and it plays inline and in the in-app pop-up — never a third-party embed, search results or new tab. Current media consists of original MP4s and generated GIFs. A new name needs an exercise-specific movement recipe and a registry entry. `exercise-videos.check.mjs` audits templates and actual player opening; `exercise-videos-live.check.mjs` decodes every generated asset and verifies the mapping. The production smoke compares all 395 deployed GIF bytes and the four MP4 bytes with the tested build. Follow `docs/EXERCISE_VISUAL_STANDARD.md` for visual acceptance; tests do not certify movement form. $0: no paid video library or subscription.
