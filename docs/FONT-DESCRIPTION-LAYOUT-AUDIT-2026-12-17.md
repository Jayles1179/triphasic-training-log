# Font / Description / Universal-Card Audit — 2026-12-17

Scope: every template (FORGED/triphasic, FURNACE, RPE, Athlete, Alloy, Conjugate, Essentials/Foundry, Functional, Megan, CGA Pulse/tut) via shared app.js/style.css rendering paths + per-program suites.

| Area | Finding | Severity | Fix |
|---|---|---|---|
| Universal card | Pre-start preview hid all set cards (cga-preview CSS) — templates appeared undeployed | Critical | Cards visible pre-start; regression test |
| Header | Brand + Log synced + Members/Control overflowed right at 390px | High | Wrap, ellipsis, min-width:0 |
| Tabs | Wrapped, Progress orphaned | High | Single-row scrollable, nowrap |
| Day cards | "Conditioning" overflowed Day 4 card | High | auto-fit minmax grid, overflow-wrap |
| PT bubble | Overlapped Start workout + timer bar | High | Safe-area padding, clock margin, panel bottom padding |
| Cache | Unversioned app.js/style.css risked stale device layout | High | ?v=20261217c on all assets |
| Fonts | Inter + Barlow Condensed named but never loaded — inconsistent fallback per surface | Medium | Single system-ui stack everywhere |
| Fonts | Label sizes down to .7rem | Medium | Minimum .8rem labels/day text; 16px body mobile (no iOS zoom) |
| Fonts | Hierarchy/line-height varied | Low | Unified heading line-height/letter-spacing; description line-height 1.5 |
| Contrast | Muted #c0c9d6 on #12161C/#181E27 and accent #FF5A1F on #0A0C0F pass AA for large/UI text; body ink #f5f7fa high contrast | Pass | Tokens retained |
| Descriptions | No lorem/placeholder/TODO in program files; exercise detail/cue present via shared card technique expandable; demo-exercise match suite | Pass | Pinned by tests |
| Card spec | Name/set/rest/demo/technique/Weight-Reps-RPE/effort/COMPLETE SET/next/vertical tracker/collapse present in shared logRow for all non-circuit templates; FURNACE circuit cards demo+technique | Pass after visibility fix | Regression tests |
| Targets | Some controls 44px | Medium | 48px minimum buttons/tabs/day/inputs; COMPLETE SET 52px; PT 56px |
