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
