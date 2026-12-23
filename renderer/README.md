# Original CGA exercise guide renderer

The catalog is frozen against the production baseline identified in
`artifacts/catalog-inventory.json`. This is authored raster 3D instructional
art, not photography or third-party video. Every exact exercise has its own
sheet and metadata. The existing eight photo-guide names remain untouched.

The checked-in WebP files are the actual release assets, not placeholders.
No image service, paid key, model download or build-time render is required
on CI or production. Blender 4.3+ and ImageMagick are needed only to rerender.

1. `python renderer/manifest.py` enumerates the baseline and resets the
   work manifest. Do not run it against a newer catalog without reconciling names.
2. `blender -b -t 4 -P renderer/render.py -- 1 16` renders all batches. A
   checkpoint records the exact asset hash; a matching completed record
   resumes without regenerating. Use a batch start/end to resume a subset.
3. For selective corrections pass the exercise IDs after start/end and set
   `CGA_CHECKPOINT_FILE=retry-checkpoint.json` or
   `focal-retry-checkpoint.json`. Explicit IDs always rerender.
4. `python renderer/finalize.py` requires all 394 source checkpoints and
   all queued retries, verifies every image and writes the exact-name registry.
5. `node --test test-harness/original-guides.test.mjs` is the media gate.
   The full application audit and live deployment smoke are mandatory too.

Review evidence is in `artifacts/visual-review.json`. These guides are
illustrations of the exercise positions and equipment, not individualized
medical or technique evaluation. The member's actual prescription remains
the source of set, rep, load, timing, readiness and fatigue decisions.

### Import reviewed realistic cards

Review the pose pair, equipment and anatomy before importing. Pass a JSON array
to `python3 renderer/import-photos.py reviewed.json`. Each record contains the
exact `exercise`, its `slug`, the source image `path` relative to the JSON,
the matching `left` and `right` pose labels, and a visual review `note`. The importer resizes the
existing render to 1440×960 and encodes the WebP locally. It uses no image
generation service. Run `python3 renderer/finalize.py` and the media gate.
The existing slug publishes the reviewed pair wherever the exercise is used.
Blender skips these replacements when the illustration batches are rerun.

### Integrate an approved realistic render (Barbell bench press and later batches)

Use `python3 renderer/integrate-approved-render.py --input review.json`.
It is fail-closed and writes nothing unless every asset is validated first:

- `exercise` and `slug` must match one exact catalog entry; variants are untouched.
- `candidate` is a WebP or base64 `.webp.b64` path inside the repository
  (for example `artifacts/render-intake/barbell-bench-press-1e520ed3.webp.b64`).
- `status` must be `PASS`; `reviewer`, `review_date` and `review_note` are required.
- The WebP must be a static image with a real VP8 or VP8L image chunk (VP8X header-only
  and animated files are rejected), 1200×600, 1440×960 or 960×640, between 1,000
  and 150,000 bytes, and match required `expected_sha256` and `expected_bytes`.
- `review_ref` must cite the independent intake approval for those exact bytes;
  `left`, `right` and an optional `cue` (existing cue kept when omitted) are required.

The script stages all writes before replacing and restores originals if a later
write fails. It updates the catalog manifest, the quality-review lists,
`production-source/web/exercise-videos.js` for that exact key and removes only an
exact-name `cgaPhotorealDemos` override when present. It prints a reminder to run
`original-guides.test.mjs`, `jason-photo-guides.test.mjs`, `photoreal-demos.test.mjs`
and the full app/template checks. Add the exact-name regression test in the
integration PR. Use `--check` to validate without writing. Example record:

```json
{"assets":[{"exercise":"Barbell bench press","slug":"barbell-bench-press-1e520ed3","candidate":"artifacts/render-intake/barbell-bench-press-1e520ed3.webp.b64","status":"PASS","reviewer":"Claude","review_date":"2026-12-23","review_note":"Exact-key independent review note.","review_ref":"https://github.com/.../issues/111#issuecomment-...","left":"Bar at lower chest","right":"Press up","expected_sha256":"<64-char hex>","expected_bytes":12345}]}
```
