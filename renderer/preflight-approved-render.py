"""Read-only exact reviewed-asset cache check. No new approvals or deployment.

Supply a full commit already independently verified in production by the
operator. HEAD and all relevant working files must match it; this script
does not authenticate release evidence or infer live status from a checkout.
Usage: python3 renderer/preflight-approved-render.py --root . \
  --verified-commit FULL_SHA "Chin-up" "Dumbbell floor press"
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

MANIFEST = "artifacts/missing-demos.json"
QUALITY = "artifacts/photo-quality-review.json"
IMPORTER = "renderer/integrate-approved-render.py"
VIDEOS = "production-source/web/exercise-videos.js"
SOURCE = "original AI-generated photorealistic two-phase exercise demonstration"
METHOD = "individual visual inspection and independent review by "
REVIEW_REF = re.compile(r"https://github\.com/Jayles1179/triphasic-training-log/issues/111#issuecomment-[1-9][0-9]*")
SHA = re.compile(r"[0-9a-f]{64}")
SLUG = re.compile(r"[a-z0-9-]+-[0-9a-f]{8}")
MAX_BYTES = 150000

class Hold(Exception):
    """The batch cannot be reused safely."""


def git(root, *args):
    env = dict(os.environ, GIT_NO_LAZY_FETCH="1", GIT_TERMINAL_PROMPT="0",
               GIT_OPTIONAL_LOCKS="0")
    # The checked-out files are available locally; no fetch or Git writes.
    result = subprocess.run(["git", "-C", str(root), *args], env=env,
                            capture_output=True, timeout=15)
    if result.returncode:
        raise Hold("source revision or tracked file unavailable")
    return result.stdout


def committed_file(root, commit, relative):
    path = root / relative
    if not path.is_relative_to(root) or path.resolve() != path or not path.is_file():
        raise Hold("file unavailable or path escapes canonical checkout")
    data = path.read_bytes()
    if data != git(root, "show", f"{commit}:{relative}"):
        raise Hold("working file does not match source commit")
    return data


def records(payload, name):
    rows = payload.get(name) if isinstance(payload, dict) else None
    if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
        raise Hold("malformed catalog or review list")
    return rows


def exactly_one(rows, name):
    found = [row for row in rows if row.get("exercise") == name]
    if len(found) != 1:
        raise Hold("unknown or duplicate exact exercise key")
    return found[0]


def required_text(value):
    return isinstance(value, str) and bool(value) and value == value.strip()


def lookup(root, commit, entries, approvals, remaining, name):
    e, a = exactly_one(entries, name), exactly_one(approvals, name)
    slug, digest, size = e.get("slug"), e.get("sha256"), e.get("bytes")
    if (not isinstance(slug, str) or not SLUG.fullmatch(slug)
            or sum(row.get("slug") == slug for row in entries) != 1
            or sum(row.get("slug") == slug for row in approvals) != 1
            or a.get("slug") != slug):
        raise Hold("unknown, duplicate or mismatched slug")
    if any(row.get("exercise") == name or row.get("slug") == slug for row in remaining):
        raise Hold("conflicting pending procedural record")
    if (not isinstance(digest, str) or not SHA.fullmatch(digest)
            or a.get("sha256") != digest or type(size) is not int
            or not 1000 < size < MAX_BYTES or type(a.get("bytes")) is not int
            or a["bytes"] != size):
        raise Hold("mismatched or malformed reviewed hash/bytes")
    r = e.get("photo_review")
    if not isinstance(r, dict):
        raise Hold("missing independent review")
    ref, method = r.get("review_ref"), r.get("method")
    if (not isinstance(ref, str) or not REVIEW_REF.fullmatch(ref)
            or ref != a.get("review_ref") or not isinstance(method, str)
            or not method.startswith(METHOD) or not required_text(method[len(METHOD):])
            or not required_text(r.get("note")) or r["note"] != a.get("note")
            or not isinstance(r.get("date"), str)
            or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", r["date"])
            or e.get("status") != "rendered-integrity-checked" or e.get("source") != SOURCE
            or not all(required_text(e.get(k)) for k in ("left", "right", "cue"))):
        raise Hold("missing or inconsistent independent review metadata")
    asset = f"production-source/media/cga-photo-{slug}.webp"
    if e.get("asset") != asset:
        raise Hold("noncanonical reviewed asset path")
    data = committed_file(root, commit, asset)
    if len(data) != size or hashlib.sha256(data).hexdigest() != digest:
        raise Hold("reviewed asset bytes or hash changed")
    # The existing importer validates WebP structure, allowed dimensions and
    # exact keys/rules. Its CHECK output must also match reviewed dimensions.
    return dict(exercise=name, slug=slug, candidate=asset, status="PASS",
                reviewer=method[len(METHOD):], review_date=r["date"],
                review_note=r["note"], review_ref=ref, left=e["left"],
                right=e["right"], cue=e["cue"], expected_sha256=digest,
                expected_bytes=size), (e.get("width"), e.get("height"))


def preflight(root, commit, keys):
    root = Path(root).resolve()
    if not isinstance(commit, str) or not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise Hold("full externally verified source commit required")
    if (not keys or not all(required_text(k) for k in keys)
            or len(set(keys)) != len(keys)):
        raise Hold("explicit unique exact exercise keys required")
    if git(root, "rev-parse", "HEAD").decode().strip() != commit:
        raise Hold("checkout HEAD does not match supplied source commit")
    if Path(git(root, "rev-parse", "--show-toplevel").decode().strip()).resolve() != root:
        raise Hold("repository root required")
    start = time.perf_counter()
    manifest = json.loads(committed_file(root, commit, MANIFEST))
    quality = json.loads(committed_file(root, commit, QUALITY))
    entries, approvals = records(manifest, "entries"), records(quality, "approved_for_staging")
    remaining = records(quality, "remaining_procedural")
    selected = [lookup(root, commit, entries, approvals, remaining, k) for k in keys]
    committed_file(root, commit, IMPORTER)
    committed_file(root, commit, VIDEOS)
    lookup_ms = (time.perf_counter() - start) * 1000
    with tempfile.TemporaryDirectory(prefix="cga-preflight-") as tmp:
        payload = Path(tmp) / "existing-review.json"
        payload.write_text(json.dumps({"assets": [item for item, _ in selected]}))
        start = time.perf_counter()
        result = subprocess.run([sys.executable, "-B", str(root / IMPORTER),
                                 "--root", str(root), "--input", str(payload), "--check"],
                                capture_output=True, text=True, timeout=30)
        check_ms = (time.perf_counter() - start) * 1000
        if result.returncode:
            raise Hold("existing importer CHECK rejected the batch")
        lines = result.stdout.splitlines()
        expected = [
            f"CHECK {item['exercise']} ({item['slug']}) {dims[0]}x{dims[1]} "
            f"{item['expected_bytes']} bytes sha256={item['expected_sha256']}"
            for item, dims in selected
        ]
        if len(lines) != len(expected) or any(line != out for line, out in zip(lines, expected)):
            raise Hold("importer CHECK disagrees with reviewed dimensions or expected unchanged mapping")
    return {"source_commit": commit, "live_status": "not_checked",
            "cache_hits": [{"exercise": item["exercise"], "slug": item["slug"],
                            "sha256": item["expected_sha256"], "bytes": item["expected_bytes"],
                            "review_ref": item["review_ref"]} for item, _ in selected],
            "lookup_ms": round(lookup_ms, 3), "importer_check_ms": round(check_ms, 3)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--verified-commit", required=True)
    parser.add_argument("keys", nargs="+")
    args = parser.parse_args()
    try:
        result = preflight(args.root, args.verified_commit, args.keys)
    except Hold as exc:
        print(json.dumps({"status": "HOLD", "reason": str(exc), "cache_hits": []}))
        return 2
    except (OSError, ValueError, subprocess.SubprocessError):
        print(json.dumps({"status": "HOLD", "reason": "malformed or unavailable input", "cache_hits": []}))
        return 2
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
