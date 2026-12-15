# One-off research job (temporary, not part of the app): search YouTube for
# a demo of each movement in demo-queries.txt and record the top candidates.
import json, subprocess, time
queries = [q.strip() for q in open("research/demo-queries.txt") if q.strip()]
out = {}
for i, q in enumerate(queries):
    term = f"ytsearch10:{q} exercise demo"
    try:
        r = subprocess.run(["yt-dlp", "--flat-playlist", "-J", "--no-warnings", term],
                           capture_output=True, text=True, timeout=90)
        data = json.loads(r.stdout or "{}")
        out[q] = [{"id": e.get("id"), "title": e.get("title"), "channel": e.get("channel") or e.get("uploader"),
                   "duration": e.get("duration"), "views": e.get("view_count")}
                  for e in data.get("entries", [])]
    except Exception as ex:
        out[q] = {"error": str(ex)}
    print(i, q, len(out[q]) if isinstance(out[q], list) else out[q], flush=True)
    time.sleep(0.5)
json.dump(out, open("demo-candidates.json", "w"), indent=1)
for q, v in out.items():
    print("CAND\t" + json.dumps({"q": q, "c": v}), flush=True)
