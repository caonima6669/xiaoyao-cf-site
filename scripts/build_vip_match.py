#!/usr/bin/env python3
"""Build the cross-VIP title match index (VIP-only origin, isolated from public data).

Scans every VIP line's static detail buckets and emits compact buckets:
  /vipmatch/bNNN.json  ->  {"t":{"<titleKey>":[[lineIndex,id,year], ...]}}

The front-end fetches exactly one small bucket per VIP detail page instead of
scanning each VIP line's full-text search index.
"""
import json
import os
import re
import shutil
import time
from datetime import datetime, timedelta, timezone

OUT_DIR = os.environ.get("VIP_MATCH_OUT_DIR") or "/home/user/xiaoyao-vip-match"
BUCKETS = int(os.environ.get("VIP_MATCH_BUCKETS") or 256)
CST = timezone(timedelta(hours=8))
LINE_ROOTS = [
    ("vip", "/home/user/xiaoyao-vip/vip"),
    ("vip2", "/home/user/xiaoyao-vip/vip2"),
    ("vip3", "/home/user/xiaoyao-vip/vip3"),
    ("vip4", "/home/user/xiaoyao-vip/vip4"),
    ("vip5", "/home/user/xiaoyao-vip/vip5"),
    ("vip6", "/home/user/xiaoyao-vip6/vip6"),
    ("vip7", "/home/user/xiaoyao-vip7/vip7"),
    ("vip8", "/home/user/xiaoyao-vip8/vip8"),
    ("vip9", "/home/user/xiaoyao-vip9/vip9"),
    ("vip10", "/home/user/xiaoyao-vip10/vip10"),
    ("vip11", "/home/user/xiaoyao-vip11/vip11"),
    ("vip12", "/home/user/xiaoyao-vip12/vip12"),
    ("vip13", "/home/user/xiaoyao-vip13/vip13"),
    ("vip14", "/home/user/xiaoyao-vip14/vip14"),
    ("vip15", "/home/user/xiaoyao-vip15/vip15"),
    ("vip16", "/home/user/xiaoyao-vip16/vip16"),
]
_env_roots = (os.environ.get("VIP_MATCH_ROOTS") or "").strip()
if _env_roots:
    LINE_ROOTS = []
    for seg in _env_roots.split(","):
        if "=" in seg:
            lid, path = seg.split("=", 1)
            LINE_ROOTS.append((lid.strip(), path.strip()))

TITLE_STRIP = re.compile(r"[《》【】\[\]（）()·•.,，。:：!！?？'\"“”‘’\-_/\\|]")


def title_key(title):
    s = re.sub(r"\s+", "", str(title or ""))
    s = TITLE_STRIP.sub("", s)
    return s.lower()


def bucket_no(key):
    h = 2166136261
    for ch in key:
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return h % BUCKETS


def main():
    t0 = time.time()
    tables = [dict() for _ in range(BUCKETS)]
    total_rows = 0
    for li, (lid, root) in enumerate(LINE_ROOTS):
        ddir = os.path.join(root, "detail")
        if not os.path.isdir(ddir):
            print(f"[vip-match] skip missing {lid}: {ddir}", flush=True)
            continue
        files = sorted(f for f in os.listdir(ddir) if re.match(r"^d\d+\.json$", f))
        seen = set()
        n = 0
        for fn in files:
            try:
                data = json.load(open(os.path.join(ddir, fn), encoding="utf-8"))
            except Exception as e:
                print(f"[vip-match] skip bad {lid}/{fn}: {e}", flush=True)
                continue
            for row in data.get("i") or []:
                if not isinstance(row, list) or len(row) < 4:
                    continue
                vid = row[0]
                key = title_key(row[1])
                if not key or vid is None:
                    continue
                dk = (str(vid), key)
                if dk in seen:
                    continue
                seen.add(dk)
                year = str(row[3] or "")
                tables[bucket_no(key)].setdefault(key, []).append([li, vid, year])
                n += 1
        total_rows += n
        print(f"[vip-match] {lid}: {n} titles", flush=True)

    out_prefix = os.path.join(OUT_DIR, "vipmatch")
    if os.path.isdir(out_prefix):
        shutil.rmtree(out_prefix)
    os.makedirs(out_prefix, exist_ok=True)
    with open(os.path.join(OUT_DIR, "_headers"), "w") as f:
        f.write("/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=300, s-maxage=86400\n")
    max_bytes = 0
    for i, table in enumerate(tables):
        path = os.path.join(out_prefix, f"b{i:03d}.json")
        tmp = path + ".tmp"
        raw = json.dumps({"t": table}, ensure_ascii=False, separators=(",", ":"))
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(raw)
        os.replace(tmp, path)
        max_bytes = max(max_bytes, len(raw.encode("utf-8")))
    meta = {
        "v": 1,
        "updated": datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00"),
        "buckets": BUCKETS,
        "lines": [x[0] for x in LINE_ROOTS],
        "entries": total_rows,
    }
    with open(os.path.join(out_prefix, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, separators=(",", ":"))
    size_mb = sum(os.path.getsize(os.path.join(out_prefix, fn)) for fn in os.listdir(out_prefix)) / 1024 / 1024
    print(f"[vip-match] done entries={total_rows} buckets={BUCKETS} size={size_mb:.1f}MB max_bucket={max_bytes/1024:.0f}KB time={time.time()-t0:.1f}s", flush=True)


if __name__ == "__main__":
    main()
