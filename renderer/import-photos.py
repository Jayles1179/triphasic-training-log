"""Install already reviewed two-pose cards from a JSON list of slug/path/labels."""
import argparse
import hashlib
import json
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "artifacts" / "missing-demos.json"
PHOTO_SOURCE = "original CGA AI-generated realistic pose pair"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reviewed", type=Path)
    args = parser.parse_args()
    reviewed_file = args.reviewed.resolve()
    reviewed = json.loads(reviewed_file.read_text())
    manifest = json.loads(MANIFEST.read_text())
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
            if not all(labels.values()):
                parser.error(f"Both reviewed pose labels are required for {entry['exercise']}")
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
            candidates.append((candidate, destination))
        for candidate, destination in candidates:
            candidate.replace(destination)
    MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    print(f"Imported {len(candidates)} reviewed cards. Run renderer/finalize.py to rebuild the registry.")


if __name__ == "__main__":
    main()
