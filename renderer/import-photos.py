"""Install already reviewed two-pose cards from a JSON list of slug/path/labels."""
import argparse
import hashlib
import json
import shutil
import subprocess
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "artifacts" / "missing-demos.json"
PHOTO_SOURCE = "original AI-generated photorealistic two-phase exercise demonstration"
QUALITY_REVIEW = ROOT / "artifacts" / "photo-quality-review.json"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reviewed", type=Path)
    args = parser.parse_args()
    reviewed_file = args.reviewed.resolve()
    reviewed = json.loads(reviewed_file.read_text())
    manifest = json.loads(MANIFEST.read_text())
    quality_review = json.loads(QUALITY_REVIEW.read_text())
    catalog = {entry["slug"]: entry for entry in manifest["entries"]}
    slugs = [card["slug"] for card in reviewed]
    if not slugs or len(set(slugs)) != len(slugs) or set(slugs) - catalog.keys():
        parser.error("Use a nonempty list of unique slugs from the exercise catalog")

    magick = shutil.which("magick")
    identify = [magick, "identify"] if magick else ["identify"]
    convert = [magick] if magick else ["convert"]
    with TemporaryDirectory(dir=ROOT) as stage:
        candidates = []
        for card in reviewed:
            entry = catalog[card["slug"]]
            if card["exercise"] != entry["exercise"]:
                parser.error(f"Exact exercise name does not match {entry['slug']}")
            labels = {side: card[side].strip() for side in ("left", "right")}
            note = card["note"].strip()
            if not all(labels.values()) or not note:
                parser.error(f"Both pose labels and a visual review note are required for {entry['exercise']}")
            source = (reviewed_file.parent / card["path"]).resolve()
            size = subprocess.check_output([*identify, "-format", "%w %h", str(source)], text=True)
            width, height = map(int, size.split())
            if width * 2 != height * 3 or width < 1440 or height < 960:
                parser.error(f"Expected a 3:2 image at least 1440×960 for {entry['exercise']}")
            destination = ROOT / "production-source" / "media" / f"cga-photo-{entry['slug']}.webp"
            candidate = Path(stage) / destination.name
            for quality in (88, 84, 80, 76):
                subprocess.run([*convert, str(source), "-strip", "-resize", "1440x960",
                                "-quality", str(quality), str(candidate)], check=True)
                data = candidate.read_bytes()
                if len(data) < 150000:
                    break
            else:
                parser.error(f"WebP size exceeds the catalog limit for {entry['exercise']}")
            entry.update(source=PHOTO_SOURCE, width=1440, height=960, bytes=len(data),
                         sha256=hashlib.sha256(data).hexdigest(), **labels)
            entry["photo_review"] = {
                "date": datetime.now(UTC).date().isoformat(),
                "method": "individual visual inspection",
                "note": note,
            }
            candidates.append((candidate, destination))
        for candidate, destination in candidates:
            candidate.replace(destination)
    MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    quality_review["method"] = "Individual visual checks of both poses, equipment, hand and foot placement, WebP dimensions and SHA-256."
    quality_review["limitation"] = "Visual checks do not provide independent coaching or clinical certification. The catalog counts photorealistic replacements separately from existing guide coverage."
    quality_review["approved_for_staging"] = [
        dict(exercise=e["exercise"], slug=e["slug"], sha256=e["sha256"], bytes=e["bytes"],
             note=e["photo_review"]["note"])
        for e in manifest["entries"] if e.get("source") == PHOTO_SOURCE
    ]
    quality_review["remaining_procedural"] = [
        dict(exercise=e["exercise"], slug=e["slug"])
        for e in manifest["entries"] if e.get("source") != PHOTO_SOURCE
    ]
    QUALITY_REVIEW.write_text(json.dumps(quality_review, indent=2, ensure_ascii=False) + "\n")
    print(f"Imported {len(candidates)} reviewed cards. Run renderer/finalize.py to rebuild the registry.")


if __name__ == "__main__":
    main()
