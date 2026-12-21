# Demo trademark audit — 2026-12-17 (Jason 9:31 PM ET)

Method: YouTube oEmbed author/title for all 292 unique pinned demo IDs
(401 exercise pins before). Coverage after: 395 pinned exercises +
6 CGA placeholders = 401 covered; 288 unique videos.

Removed (in-frame brand watermark, FitnessBlender): Broad jump,
Standing broad jump, Benchmark — broad jump (96zJo3nlmHI), Russian twist
(4wNNCQj2mV4), Tuck jump (BDA3DERQKFk), Wall sit (-cdph8hv0O0).
These show an elegant CGA placeholder + technique until original or
unbranded licensed demos replace them (photoreal library REC-VIS-002).

Surface fix for every demo: third-party thumbnails (which carry logos/
watermarks, e.g. Fitness Blender, Runner's World) no longer render in
CGA. The card shows a CGA-branded demo area; the pinned video plays
inline through the YouTube embed on tap. Remaining pins include other
channels (PureGym 19, Live Lean TV 24, NASM 11, etc.) — their marks can
appear inside the player itself; replacing them wholesale awaits the
original photoreal library. Regression: brandedDemoBlocklist ids must
never return to the registry (exercise-videos + pulse-correction suites).

## Update Dec 21, 2026 — Tranche 1 photoreal integration

All 46 Tranche 1 reels were frame-inspected with no logos, text, trademarks, or watermarks. The four FitnessBlender-blocked names (Standing broad jump / Broad jump / Benchmark — broad jump, Russian twist, Tuck jump, Wall sit) now show original CGA photoreal reels; the brandedDemoBlocklist remains enforced and no blocked id is pinned (test-harness/photoreal-demos.test.mjs). No third-party thumbnail appears on the CGA surface for photoreal names — the poster is a frame from the CGA reel itself.
