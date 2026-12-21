# CGA demo licensing register

Every first-party demonstration asset shipped in the app, its provenance, and
the inspection verdict that cleared it. No third-party logos, trademarks, or
branding may appear in any CGA demo (Jason, Dec 17, 2026). Assets whose frames
carry another company's marks are removed to a CGA placeholder — see
`docs/DEMO-TRADEMARK-AUDIT-2026-12-17.md` and the `brandedDemoBlocklist` in
`production-source/web/exercise-videos.js`.

## REC-VIS-002 Tranche 1 — photoreal reels (integrated Dec 21, 2026)

- Authorization: Jason approved REC-VIS-002 Dec 17, 2026 (replace everything
  possible across the catalog with generated photoreal reels, individually
  inspected; otherwise most accurate unbranded demo or CGA placeholder).
  Integration go-ahead: Jason, Dec 21, 2026, 1:29 PM ET ("Go ahead — process
  the flagged repo content for Live Coaching and Tranche 1").
- Provenance: original AI-generated video created for CGA Athletics
  (same athlete/gym/camera standard), no third-party footage, logos, text, or
  watermarks. CGA owns the generated assets for use in its products.
- Inspection: every reel frame-inspected before packaging. 40 new PASS +
  6 approved sample PASS = 46 assets covering 48 exact exercise names
  (Broad jump and Benchmark — broad jump share the Standing broad jump reel).
  Minor caveats recorded at packaging: tuck-jump arm height on one rep,
  bird-dog frame-edge touch, single-leg RDL orientation drift, calf-raise
  modest heel drop. No logos/text/trademarks in any PASS reel.
- FAIL, deliberately not integrated: Barbell bench press (bar bottom position
  high toward upper chest/chin, elbows flare beyond 45–75°) and Kettlebell
  swing (elbows bend, bell pulled to chest instead of straight-arm float).
  Their existing exact demos remain until corrective regeneration passes
  inspection.
- Files: mobile encodes are 540×960, no audio, ~12 MB total. They are
  committed as base64 text in `production-source/media-src/*.b64` because the
  GitHub connector available to the integrating agent accepts UTF-8 only;
  `production-source/scripts/build.mjs` decodes them into
  `production-source/media/` (Workers Assets) on every build and verifies
  each file's SHA-256 and byte count against
  `production-source/media-src/manifest.json`, failing the build on any
  mismatch. Posters are 360×640 WebP frames extracted from the inspected
  reels themselves. When direct git access is available, the `.b64` files can
  be replaced by the binary assets in `media/` and the decode step removed;
  the manifest hashes remain the integrity record either way.
- Precedence: photoreal reel > original photo guide > original local clip >
  pinned external video. Exact exercise names only; unknown names never
  borrow a similarly named demo.

## Earlier first-party media

- Original two-pose photo guides (`production-source/media/cga-photo-*.webp`,
  Dec 18–21, 2026): original CGA illustrations/photos, exact-name, reviewed
  per exercise. See `docs/EXERCISE_VISUAL_STANDARD.md`.
- Original local clips (`production-source/web/cga-demo-*.mp4`): CGA-created
  instructional animations for the four trademark-sweep placeholders
  (broad jump, Russian twist, tuck jump, wall sit). Superseded on the card
  surface by the Tranche 1 photoreal reels for those names; files retained.
