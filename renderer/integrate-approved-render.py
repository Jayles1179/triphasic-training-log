"""Integrate individually reviewed, approved two-pose WebP exercise renders.

Input is a JSON file with an `assets` list. Every asset is validated before
any file is written (fail closed): exact exercise key and slug, reviewed PASS
record, WebP structure/dimensions/byte limit and optional expected SHA-256.
The same exact key is updated across the shared catalog, the quality review
and the generated photo-guide registry. Nearby or variant keys are untouched.
"""
import argparse
import base64
import hashlib
import json
import os
import re
import uuid
from pathlib import Path

ROOT_DEFAULT = Path(__file__).resolve().parents[1]
PHOTO_SOURCE = "original AI-generated photorealistic two-phase exercise demonstration"
ALLOWED_DIMENSIONS = {(1200, 600), (1440, 960), (960, 640)}
MAX_BYTES = 150000


def fail(message):
    raise SystemExit(f"ERROR: {message}")


def webp_dimensions(data):
    if len(data) < 12 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        fail("Candidate is not a WebP file")
    if int.from_bytes(data[4:8], "little") + 8 != len(data):
        fail("Candidate WebP RIFF size does not match its byte length")
    position = 12
    canvas = image = None
    while position + 8 <= len(data):
        tag = data[position:position + 4]
        size = int.from_bytes(data[position + 4:position + 8], "little")
        start = position + 8
        if start + size > len(data):
            fail("Candidate WebP has a truncated chunk")
        if size % 2 and start + size + 1 > len(data):
            fail("Candidate WebP is missing chunk padding")
        if tag == b"VP8X":
            if size != 10:
                fail("Candidate WebP has an invalid VP8X chunk")
            canvas = (1 + int.from_bytes(data[start + 4:start + 7], "little"),
                      1 + int.from_bytes(data[start + 7:start + 10], "little"))
        elif tag in (b"ANIM", b"ANMF"):
            fail("Animated WebP candidates are not allowed")
        elif tag == b"VP8 ":
            if size < 10 or data[start + 3:start + 6] != b"\x9d\x01\x2a":
                fail("Candidate WebP has an invalid VP8 image chunk")
            image = (int.from_bytes(data[start + 6:start + 8], "little") & 0x3fff,
                     int.from_bytes(data[start + 8:start + 10], "little") & 0x3fff)
        elif tag == b"VP8L":
            if size < 5 or data[start] != 0x2f:
                fail("Candidate WebP has an invalid VP8L image chunk")
            bits = int.from_bytes(data[start + 1:start + 5], "little")
            image = ((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1)
        position = start + size + (size % 2)
    if image is None:
        fail("Candidate WebP has no VP8/VP8L raster image chunk")
    if canvas is not None and canvas != image:
        fail("Candidate WebP VP8X canvas does not match its image chunk")
    return image


def read_candidate(root, relative_path):
    path = (root / relative_path).resolve()
    try:
        path.relative_to(root.resolve())
    except ValueError:
        fail(f"Candidate path must stay inside the repository: {relative_path}")
    if not path.is_file():
        fail(f"Candidate file not found: {relative_path}")
    raw = path.read_bytes()
    if path.suffix == ".b64":
        try:
            return base64.b64decode(re.sub(rb"\s+", b"", raw), validate=True)
        except Exception:
            fail(f"Candidate base64 is invalid: {relative_path}")
    return raw


def replace_exact_entry(source, exercise, block_name, value):
    key = json.dumps(exercise, ensure_ascii=False)
    block = re.search(rf"const {block_name} = Object\.freeze\(\{{[\s\S]*?\}}\);", source)
    if not block:
        fail(f"Could not locate {block_name} in exercise-videos.js")
    start, end = block.start(), block.end()
    pattern = re.compile(rf"^  {re.escape(key)}: .*?(,?)$", re.MULTILINE)
    found = list(pattern.finditer(source[start:end]))
    if len(found) != 1:
        fail(f"Expected exactly one {block_name} entry for {exercise}, found {len(found)}")
    match = found[0]
    replacement = f"  {key}: {json.dumps(value, ensure_ascii=False, separators=(',', ':'))}{match.group(1)}"
    return source[:start + match.start()] + replacement + source[start + match.end():]


def remove_photoreal_override(source, exercise):
    block = re.search(r"const cgaPhotorealDemos = Object\.freeze\(\{[\s\S]*?\}\);", source)
    if not block:
        fail("Could not locate cgaPhotorealDemos in exercise-videos.js")
    key = json.dumps(exercise, ensure_ascii=False)
    start, end = block.start(), block.end()
    pattern = re.compile(rf"^  {re.escape(key)}: [^\n]*\n", re.MULTILINE)
    matches = list(pattern.finditer(source[start:end]))
    if len(matches) > 1:
        fail(f"Multiple cgaPhotorealDemos entries for {exercise}")
    if not matches:
        return source, False
    match = matches[0]
    return source[:start + match.start()] + source[start + match.end():], True


def prepare(root, input_path):
    try:
        payload = json.loads(input_path.read_text())
    except Exception as error:
        fail(f"Review file is not valid JSON: {error}")
    assets = payload.get("assets") if isinstance(payload, dict) else None
    if not isinstance(assets, list) or not assets:
        fail("Review file must contain a non-empty `assets` list")
    manifest_path = root / "artifacts/missing-demos.json"
    quality_path = root / "artifacts/photo-quality-review.json"
    videos_path = root / "production-source/web/exercise-videos.js"
    manifest_text = manifest_path.read_text()
    quality_text = quality_path.read_text()
    videos_text = videos_path.read_text()
    manifest = json.loads(manifest_text)
    quality = json.loads(quality_text)
    entries = manifest.get("entries")
    if not isinstance(entries, list):
        fail("missing-demos.json has no entries list")
    approved = quality.get("approved_for_staging")
    remaining = quality.get("remaining_procedural")
    if not isinstance(approved, list) or not isinstance(remaining, list):
        fail("photo-quality-review.json is missing review lists")

    seen = set()
    prepared = []
    for item in assets:
        if not isinstance(item, dict):
            fail("Each asset record must be an object")
        exercise = str(item.get("exercise", "")).strip()
        slug = str(item.get("slug", "")).strip()
        if not exercise or not slug:
            fail("Each asset needs an exact exercise key and slug")
        if exercise in seen:
            fail(f"Duplicate exercise in review file: {exercise}")
        seen.add(exercise)
        matches = [entry for entry in entries if entry.get("exercise") == exercise]
        if len(matches) != 1:
            fail(f"Expected exactly one catalog entry for {exercise}, found {len(matches)}")
        entry = matches[0]
        if entry.get("slug") != slug:
            fail(f"Slug mismatch for {exercise}: catalog has {entry.get('slug')}, review has {slug}")
        if str(item.get("status", "")).upper() != "PASS":
            fail(f"{exercise}: independent review status must be PASS")
        reviewer = str(item.get("reviewer", "")).strip()
        note = str(item.get("review_note", "")).strip()
        review_date = str(item.get("review_date", "")).strip()
        left = str(item.get("left", "")).strip()
        right = str(item.get("right", "")).strip()
        cue = str(item.get("cue", entry.get("cue", ""))).strip()
        if not reviewer or not note or not re.match(r"^\d{4}-\d{2}-\d{2}", review_date):
            fail(f"{exercise}: reviewer, review_date and review_note are required")
        if not left or not right or not cue:
            fail(f"{exercise}: both pose labels and a cue are required")
        candidate_path = str(item.get("candidate", "")).strip()
        if not candidate_path:
            fail(f"{exercise}: candidate path is required")
        data = read_candidate(root, candidate_path)
        if not (1000 < len(data) < MAX_BYTES):
            fail(f"{exercise}: WebP byte size {len(data)} is outside the catalog limit")
        width, height = webp_dimensions(data)
        if (width, height) not in ALLOWED_DIMENSIONS:
            fail(f"{exercise}: WebP dimensions {width}x{height} are not an allowed guide size")
        digest = hashlib.sha256(data).hexdigest()
        expected_sha = str(item.get("expected_sha256", "")).strip().lower()
        if not re.fullmatch(r"[0-9a-f]{64}", expected_sha):
            fail(f"{exercise}: expected_sha256 (64 hex characters) is required")
        if expected_sha != digest:
            fail(f"{exercise}: candidate SHA-256 does not match expected_sha256")
        expected_bytes = item.get("expected_bytes")
        if not isinstance(expected_bytes, int) or isinstance(expected_bytes, bool):
            fail(f"{exercise}: expected_bytes is required")
        if expected_bytes != len(data):
            fail(f"{exercise}: candidate byte count does not match expected_bytes")
        review_ref = str(item.get("review_ref", "")).strip()
        if not review_ref:
            fail(f"{exercise}: review_ref (independent intake approval reference) is required")
        prepared.append({
            "entry": entry, "data": data, "exercise": exercise, "slug": slug,
            "width": width, "height": height, "bytes": len(data), "sha256": digest,
            "left": left, "right": right, "cue": cue, "reviewer": reviewer,
            "review_date": review_date, "review_note": note, "review_ref": review_ref,
            "asset": f"production-source/media/cga-photo-{slug}.webp"
        })

    for item in prepared:
        entry = item["entry"]
        entry.update(
            source=PHOTO_SOURCE, asset=item["asset"], sha256=item["sha256"],
            bytes=item["bytes"], width=item["width"], height=item["height"],
            left=item["left"], right=item["right"], cue=item["cue"],
            photo_review={
                "date": item["review_date"],
                "method": f"individual visual inspection and independent review by {item['reviewer']}",
                "note": item["review_note"],
                "review_ref": item["review_ref"],
            },
        )
        approved[:] = [row for row in approved if row.get("exercise") != item["exercise"]]
        approved.append({
            "exercise": item["exercise"], "slug": item["slug"], "sha256": item["sha256"],
            "bytes": item["bytes"], "note": item["review_note"], "review_ref": item["review_ref"],
        })
        remaining[:] = [row for row in remaining if row.get("exercise") != item["exercise"]]
        alt = (f"Original CGA AI-generated photo guide: {item['exercise']}. "
               f"Left: {item['left']}. Right: {item['right']}.")
        value = {
            "slug": item["slug"], "left": item["left"], "right": item["right"],
            "cue": item["cue"], "alt": alt, "width": item["width"], "height": item["height"],
        }
        videos_text = replace_exact_entry(videos_text, item["exercise"], "cgaPhotoDemonstrations", value)
        videos_text, removed = remove_photoreal_override(videos_text, item["exercise"])
        item["removed_photoreal"] = removed

    manifest_text = json.dumps(manifest, indent=2, ensure_ascii=False) + "\n"
    quality_text = json.dumps(quality, indent=2, ensure_ascii=False) + "\n"
    return prepared, manifest_path, manifest_text, quality_path, quality_text, videos_path, videos_text


def atomic_write(changes):
    """Stage every change first, then replace; restore originals on failure."""
    originals, temps = {}, {}
    try:
        for destination, data in changes:
            destination.parent.mkdir(parents=True, exist_ok=True)
            originals[destination] = destination.read_bytes() if destination.is_file() else None
            temporary = destination.with_name(f".{destination.name}.cga-tmp-{uuid.uuid4().hex}")
            temporary.write_bytes(data)
            temps[destination] = temporary
        replaced = []
        try:
            for destination, temporary in temps.items():
                os.replace(temporary, destination)
                temps[destination] = None
                replaced.append(destination)
        except Exception as error:
            for destination in reversed(replaced):
                original = originals[destination]
                if original is None:
                    destination.unlink(missing_ok=True)
                else:
                    destination.write_bytes(original)
            fail(f"Write failed and was rolled back: {error}")
    finally:
        for temporary in temps.values():
            if temporary is not None and temporary.exists():
                temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True, help="Reviewed assets JSON")
    parser.add_argument("--root", type=Path, default=ROOT_DEFAULT, help="Repository root")
    parser.add_argument("--check", action="store_true", help="Validate only; write nothing")
    args = parser.parse_args()
    root = args.root.resolve()
    prepared, manifest_path, manifest_text, quality_path, quality_text, videos_path, videos_text = prepare(root, args.input.resolve())
    for item in prepared:
        print(f"{'CHECK' if args.check else 'INTEGRATE'} {item['exercise']} ({item['slug']}) "
              f"{item['width']}x{item['height']} {item['bytes']} bytes sha256={item['sha256']}"
              + (" [removed photoreal override]" if item["removed_photoreal"] else ""))
    if args.check:
        return
    changes = [(root / item["asset"], item["data"]) for item in prepared]
    changes += [(manifest_path, manifest_text.encode()), (quality_path, quality_text.encode()), (videos_path, videos_text.encode())]
    atomic_write(changes)
    print(f"Integrated {len(prepared)} approved render(s). Run the media gates and add/update the exact-name regression test.")


if __name__ == "__main__":
    main()
