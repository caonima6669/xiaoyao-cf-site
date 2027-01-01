#!/usr/bin/env python3
"""Build the standalone VIP static data package (isolated from public catalog).

Input:  /home/user/xiaoyao-vip-cache/raw/*.json (+ categories.json/meta.json)
Output: /home/user/xiaoyao-vip/
  _headers
  vip/meta.json
  vip/list/all/pNNN.json
  vip/list/<tid>/pNNN.json
  vip/detail/d000.json ... d511.json
  vip/search/meta.json, cNNN.json, gNN.json
"""
import json
import os
import re
import shutil
import time
from datetime import datetime, timedelta, timezone

CACHE_DIR = os.environ.get("VIP_CACHE_DIR") or "/home/user/xiaoyao-vip-cache"
RAW_DIR = os.path.join(CACHE_DIR, "raw")
CAT_PATH = os.path.join(CACHE_DIR, "categories.json")
OUT_DIR = os.environ.get("VIP_OUT_DIR") or "/home/user/xiaoyao-vip"
LINE_ID = os.environ.get("VIP_LINE_ID") or "vip"
if not re.match(r"^[a-z0-9_]+$", LINE_ID):
    raise SystemExit(f"invalid VIP_LINE_ID: {LINE_ID}")
PREFIX_DIR = os.path.join(OUT_DIR, LINE_ID)
PAGE_SIZE = 200
DETAIL_BUCKETS = 512
SEARCH_BUCKETS = 64
SEARCH_CHUNK_SIZE = 100
CST = timezone(timedelta(hours=8))

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DEAD_PICS_FILE = os.path.join(REPO_ROOT, "manifests", "vip_dead_pics.txt")


def norm_pic(u):
    """与 update_sprite.norm / 前端 imgUrl 同一套封面 URL 归一化。"""
    u = str(u or "").strip()
    i = u.find("#err")
    if i > -1:
        u = u[:i]
    u = u.strip()
    if not u:
        return ""
    if u.startswith("//"):
        u = "https:" + u
    if u.startswith("http://"):
        u = "https://" + u[7:]
    return u


def pic_hash(u):
    """fnv1a32（utf-16-le），与精灵图索引 hash 一致。"""
    h = 2166136261
    b = norm_pic(u).encode("utf-16-le")
    for i in range(0, len(b), 2):
        h ^= b[i] | (b[i + 1] << 8)
        h = (h * 16777619) & 0xFFFFFFFF
    return h


def load_dead_pics():
    out = set()
    try:
        with open(DEAD_PICS_FILE, encoding="utf-8") as f:
            for line in f:
                line = line.strip().lower()
                if len(line) == 8:
                    try:
                        out.add(int(line, 16))
                    except ValueError:
                        pass
    except OSError:
        pass
    return out


def bucket_no(s):
    h = 2166136261
    for ch in str(s):
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return h % DETAIL_BUCKETS


def gram_bucket(gram):
    h = 2166136261
    for ch in gram:
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return h % SEARCH_BUCKETS


def compact_text(s):
    return re.sub(r"\s+", "", (s or "").lower())


def write_json(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def id_sort_value(v):
    try:
        return int(v)
    except Exception:
        return 0


def score_val(s):
    try:
        x = float(s)
        return round(x, 1) if x > 0 else ""
    except Exception:
        return ""


def has_playable(it):
    url = (it.get("vod_play_url") or "").strip()
    return bool(url and ("http" in url or "m3u8" in url or ".mp4" in url))


def main():
    started = time.time()
    cats_path = CAT_PATH if os.path.exists(CAT_PATH) else os.path.join(CACHE_DIR, "meta.json")
    src_cats = []
    if os.path.exists(CAT_PATH):
        try:
            src_cats = json.load(open(CAT_PATH, encoding="utf-8"))
        except Exception:
            src_cats = []
    seen = {}
    store_path = os.path.join(CACHE_DIR, "vip_items.sqlite")
    if os.path.exists(store_path):
        # 增量库：每条记录已按 vod_id 去重并是最新版本
        import sqlite3
        conn = sqlite3.connect(store_path)
        try:
            for (raw,) in conn.execute("SELECT data FROM items"):
                try:
                    it = json.loads(raw)
                except Exception:  # noqa: BLE001
                    continue
                vid = it.get("vod_id")
                if vid is None or not it.get("vod_name"):
                    continue
                seen[vid] = it
        finally:
            conn.close()
    else:
        raw_files = sorted(f for f in os.listdir(RAW_DIR) if re.match(r"^\d{4}\.json$", f))
        for fn in raw_files:
            try:
                arr = json.load(open(os.path.join(RAW_DIR, fn), encoding="utf-8"))
            except Exception as e:
                print(f"[vip-build:{LINE_ID}] skip bad raw {fn}: {e}", flush=True)
                continue
            for it in arr:
                vid = it.get("vod_id")
                if vid is None or not it.get("vod_name"):
                    continue
                if vid not in seen:
                    seen[vid] = it
    raw_total = len(seen)
    dead = load_dead_pics()
    items = [it for it in seen.values() if has_playable(it)]
    if dead:
        before_dead = len(items)
        items = [it for it in items if pic_hash(it.get("vod_pic")) not in dead]
        dead_skipped = before_dead - len(items)
    else:
        dead_skipped = 0
    # sort newest first, then id desc
    items.sort(key=lambda x: (str(x.get("vod_time") or ""), id_sort_value(x.get("vod_id"))), reverse=True)
    total = len(items)

    # Source categories in source order; append any unseen category ids from items.
    cat_names = {int(c["id"]): c["name"] for c in src_cats if isinstance(c, dict) and c.get("id") is not None}
    for it in items:
        tid = int(it.get("type_id") or 0)
        if tid > 0 and tid not in cat_names:
            cat_names[tid] = it.get("type_name") or str(tid)
    by_cat = {}
    for it in items:
        tid = int(it.get("type_id") or 0)
        by_cat[tid] = by_cat.get(tid, 0) + 1
    categories = []
    cat_by_name = {}
    listed_ids = set()
    def add_cat(tid, name, cnt):
        entry = cat_by_name.get(name)
        if entry is not None:
            entry["count"] += cnt
            entry["_tids"].append(tid)
        else:
            entry = {"id": tid, "name": name, "count": cnt, "_tids": [tid]}
            cat_by_name[name] = entry
            categories.append(entry)
        listed_ids.add(tid)
    for c in src_cats:
        try:
            tid = int(c.get("id"))
        except Exception:
            continue
        if by_cat.get(tid, 0) > 0:
            add_cat(tid, c.get("name") or str(tid), by_cat[tid])
    for tid, cnt in sorted(by_cat.items(), key=lambda kv: -kv[1]):
        if tid > 0 and tid not in listed_ids and cnt > 0:
            add_cat(tid, cat_names.get(tid, str(tid)), cnt)
    public_categories = [{"id": c["id"], "name": c["name"], "count": c["count"]} for c in categories]

    os.makedirs(OUT_DIR, exist_ok=True)
    if os.path.isdir(PREFIX_DIR):
        shutil.rmtree(PREFIX_DIR)
    os.makedirs(PREFIX_DIR, exist_ok=True)
    with open(os.path.join(OUT_DIR, "_headers"), "w") as f:
        f.write("/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=300, s-maxage=86400\n")

    def to_list_row(it):
        tid = int(it.get("type_id") or 0)
        tname = it.get("type_name") or cat_names.get(tid, "")
        return [
            it.get("vod_id"), it.get("vod_name"), it.get("vod_pic") or "",
            it.get("vod_year") or "", it.get("vod_area") or "", it.get("vod_remarks") or "",
            tname, score_val(it.get("vod_douban_score")), tid, it.get("vod_time") or "",
        ]

    def write_list(cid, arr):
        pages = max(1, (len(arr) + PAGE_SIZE - 1) // PAGE_SIZE)
        for p in range(pages):
            chunk = arr[p * PAGE_SIZE:(p + 1) * PAGE_SIZE]
            out = {"v": 1, "page": p + 1, "pages": pages, "total": len(arr), "items": [to_list_row(x) for x in chunk]}
            write_json(os.path.join(PREFIX_DIR, "list", str(cid), f"p{p + 1:03d}.json"), out)
        return pages

    all_pages = write_list("all", items)
    for c in categories:
        member = set(c.get("_tids") or [c["id"]])
        write_list(str(c["id"]), [x for x in items if int(x.get("type_id") or 0) in member])

    # detail buckets
    detail_buckets = [[] for _ in range(DETAIL_BUCKETS)]
    for it in items:
        vid = it.get("vod_id")
        tid = int(it.get("type_id") or 0)
        tname = it.get("type_name") or cat_names.get(tid, "")
        row = [
            vid, it.get("vod_name"), it.get("vod_pic") or "", it.get("vod_year") or "",
            tname, it.get("vod_remarks") or "", it.get("vod_play_from") or "videojs",
            it.get("vod_play_url") or "", tid,
        ]
        detail_buckets[bucket_no(vid)].append(row)
    for i, rows in enumerate(detail_buckets):
        write_json(os.path.join(PREFIX_DIR, "detail", f"d{i:03d}.json"), {"i": rows})
    del detail_buckets

    # search index: per-doc metadata chunks (100 docs each) + gram -> doc-index postings
    search_dir = os.path.join(PREFIX_DIR, "search")
    os.makedirs(search_dir, exist_ok=True)
    grams = {}
    chunk_buf = []
    chunk_no = 0
    for doc_idx, it in enumerate(items):
        vid = it.get("vod_id")
        name = it.get("vod_name") or ""
        year = it.get("vod_year") or ""
        tid = int(it.get("type_id") or 0)
        tname = it.get("type_name") or cat_names.get(tid, "")
        rec = [
            vid, name, it.get("vod_pic") or "", year, tname,
            it.get("vod_remarks") or "", tid, it.get("vod_time") or "",
        ]
        chunk_buf.append(rec)
        compact = compact_text(name + " " + year + " " + tname)
        gs = set(compact)
        for i in range(len(compact) - 1):
            gs.add(compact[i:i + 2])
        for g in gs:
            grams.setdefault(g, []).append(doc_idx)
        if len(chunk_buf) >= SEARCH_CHUNK_SIZE:
            write_json(os.path.join(search_dir, f"c{chunk_no:03d}.json"), {"items": chunk_buf})
            chunk_no += 1
            chunk_buf = []
    if chunk_buf:
        write_json(os.path.join(search_dir, f"c{chunk_no:03d}.json"), {"items": chunk_buf})
        chunk_no += 1
    gbuckets = [dict() for _ in range(SEARCH_BUCKETS)]
    gram_count = len(grams)
    for g, idxs in grams.items():
        gbuckets[gram_bucket(g)][g] = idxs
    grams.clear()
    del grams
    for i, mapping in enumerate(gbuckets):
        write_json(os.path.join(search_dir, f"g{i:02d}.json"), mapping)
    search_meta = {
        "v": 2, "chunks": chunk_no, "chunkSize": SEARCH_CHUNK_SIZE,
        "buckets": SEARCH_BUCKETS, "total": total, "mode": "posting",
    }
    write_json(os.path.join(search_dir, "meta.json"), search_meta)

    stamp = datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00")
    vip_meta = {
        "v": 1,
        "updated": stamp,
        "total": total,
        "rawTotal": raw_total,
        "pageSize": PAGE_SIZE,
        "allPages": all_pages,
        "categories": public_categories,
        "search": {"chunks": chunk_no, "chunkSize": SEARCH_CHUNK_SIZE, "buckets": SEARCH_BUCKETS},
    }
    write_json(os.path.join(PREFIX_DIR, "meta.json"), vip_meta)
    size_mb = sum(os.path.getsize(os.path.join(dp, fn)) for dp, _, fns in os.walk(PREFIX_DIR) for fn in fns) / 1024 / 1024
    print(f"[vip-build:{LINE_ID}] raw={raw_total} playable={total} pages={all_pages} categories={len(categories)} "
          f"chunks={chunk_no} grams={gram_count} deadPicSkipped={dead_skipped} files_size={size_mb:.1f}MB time={time.time()-started:.1f}s", flush=True)
    print(f"[vip-build:{LINE_ID}] categories: " + ", ".join(f"{c['id']}:{c['name']}={c['count']}" for c in categories), flush=True)


if __name__ == "__main__":
    main()