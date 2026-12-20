#!/usr/bin/env python3
"""Build small first-screen files for the library categories.

`top-<source>.json` contains up to 120 titles per type and is 5–13 MB raw.
The category page only needs the newest 120 titles of one category (or one
sub-category) for its first six screens. This script writes those small files
under `data/topcat/<source>/`, plus real total counts so the UI still shows the
correct "共 N 部作品".
"""
import json
import os
import subprocess
import sys
from collections import OrderedDict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import type_rules  # noqa: E402
DATA = os.path.join(ROOT, "data")
OUT = os.path.join(DATA, "topcat")
# Dedicated shard repo (large bodies live here, not in the main repo).
SHARD = os.environ.get("SHARD_DIR") or os.path.join(ROOT, "..", "mujian-shard-04")
LIMIT = 120
SOURCES = ("lz", "ff", "yy", "hy", "ry", "bd", "hh", "sub", "jy", "bf", "kc", "mg", "zy", "jl", "mj", "yh", "wj", "uk", "gs")


def shard_path(file, source):
    """Locate a shard body: main repo data/pages/ by default; the jy shard repo
    holds the jy bodies, which are not checked into the main repo."""
    local = os.path.join(DATA, "pages", file)
    if os.path.exists(local):
        return local
    if source == "jy":
        return os.path.join(SHARD, "data", file)
    return local


def categories():
    code = r"""
const fs=require('fs'),vm=require('vm');
const ctx={window:{}, console};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1],'utf8'), ctx);
process.stdout.write(JSON.stringify(ctx.window.MJ.CATEGORIES));
"""
    out = subprocess.check_output(
        ["node", "-e", code, os.path.join(ROOT, "assets/js/config.js")], text=True)
    return json.loads(out)


def source_ids(cat, source):
    return {str(x) for x in (cat.get("ids") or {}).get(source, [])}


def iter_items(source):
    with open(os.path.join(DATA, "pages", "index.json"), encoding="utf-8") as f:
        index = json.load(f)
    meta = (index.get("sources") or {}).get(source) or {}
    for page in meta.get("pages", []):
        with open(shard_path(page["file"], source), encoding="utf-8") as f:
            doc = json.load(f)
        for item in doc.get("items", []):
            if isinstance(item, dict) and type_rules.is_commentary(source, item.get("type_id"), item.get("type_name"), item.get("vod_name")):
                continue
            yield item


def _counts_from_top(source, cats):
    """Aggregate counts from top-<source>.json (tid -> n), used when the full
    shard bodies are not checked out locally (they live in the shard repo)."""
    with open(os.path.join(DATA, f"top-{source}.json"), encoding="utf-8") as f:
        tc = json.load(f).get("counts") or {}
    counts = {}
    for cat in cats:
        key = cat.get("key")
        ids = source_ids(cat, source)
        counts[key] = sum(int(tc.get(str(tid), 0)) for tid in ids) if key != "all" else sum(int(v) for v in tc.values())
        for sub in cat.get("subs") or []:
            sids = source_ids(sub, source)
            if sids:
                counts[f"{key}-{sub.get('key')}"] = sum(int(tc.get(str(tid), 0)) for tid in sids)
    return counts


def build_counts(cats):
    """Count every title once per category/sub-category/sub-category from the real shards."""
    result = {}
    for source in SOURCES:
        # If the full shard bodies are not checked out locally (they live in a
        # dedicated shard repo / Pages project), aggregate counts from the top
        # file instead of scanning the shards.
        local_pages = [p["file"] for p in
                       ((json.load(open(os.path.join(DATA, "pages", "index.json")))
                         .get("sources") or {}).get(source) or {}).get("pages", [])]
        bodies_local = all(os.path.exists(os.path.join(DATA, "pages", f)) for f in local_pages)
        if source == "jy" or not bodies_local:
            result[source] = _counts_from_top(source, cats)
            print(f"{source}: counted " + ", ".join(f"{k}={v}" for k, v in result[source].items()
                                                if k in ("all", "movie", "tv", "variety", "anime")))
            continue
        cat_sets = []
        sub_sets = []
        for cat in cats:
            key = cat.get("key")
            ids = source_ids(cat, source)
            # 只有「全部」用 None 表示不按类型过滤；无映射的线路该分类应为 0，不能算成全站
            cat_sets.append((key, None if key == "all" else ids))
            for sub in cat.get("subs") or []:
                sids = source_ids(sub, source)
                if sids:
                    sub_sets.append((f"{key}-{sub.get('key')}", sids))
        counts = {key: 0 for key, _ in cat_sets}
        counts.update({key: 0 for key, _ in sub_sets})
        for item in iter_items(source):
            tid = str(item.get("type_id"))
            t1 = str(item.get("type_id_1"))
            for key, ids in cat_sets:
                if ids is None or tid in ids or t1 in ids:
                    counts[key] += 1
            for key, ids in sub_sets:
                if tid in ids or t1 in ids:
                    counts[key] += 1
        result[source] = counts
        print(f"{source}: counted " + ", ".join(f"{k}={v}" for k, v in counts.items()
                                                if k in ("all", "movie", "tv", "variety", "anime")))
    return result


def collect(groups, ids):
    seen = set()
    items = []
    ids = set(ids)
    for group in groups.values():
        for item in group:
            if type_rules.is_commentary("", 0, item.get("type_name"), item.get("vod_name")):
                continue
            if str(item.get("type_id")) not in ids and str(item.get("type_id_1")) not in ids:
                continue
            vid = item.get("vod_id")
            if vid in seen:
                continue
            seen.add(vid)
            items.append(item)
    items.sort(key=lambda x: str(x.get("vod_time") or ""), reverse=True)
    return items[:LIMIT]


def write(path, source, key, items, total, updated):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump({"updated": updated, "source": source, "cat": key,
                   "count": len(items), "total": total, "items": items}, f,
                  ensure_ascii=False, separators=(",", ":"))
    os.replace(path + ".tmp", path)
    print(f"{source}/{key}: {len(items)} items / total {total}, {os.path.getsize(path)//1024} KiB")


def main():
    cats = categories()
    counts_path = os.path.join(OUT, "counts.json")
    if os.path.exists(counts_path) and "--counts" not in sys.argv:
        with open(counts_path, encoding="utf-8") as f:
            counts = json.load(f)
    else:
        counts = build_counts(cats)
        os.makedirs(OUT, exist_ok=True)
        with open(counts_path + ".tmp", "w", encoding="utf-8") as f:
            json.dump(counts, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(counts_path + ".tmp", counts_path)

    only = set(x for x in (os.environ.get("TOPCAT_ONLY") or "").split(",") if x)
    for source in SOURCES:
        if only and source not in only:
            continue
        with open(os.path.join(DATA, f"top-{source}.json"), encoding="utf-8") as f:
            doc = json.load(f)
        groups = doc.get("items") or {}
        updated = doc.get("updated")
        for cat in cats:
            key = cat.get("key")
            ids = source_ids(cat, source)
            if not ids and key != "all":
                continue
            if key == "all":
                items = []
                seen = set()
                for group in groups.values():
                    for item in group:
                        if type_rules.is_commentary("", 0, item.get("type_name"), item.get("vod_name")):
                            continue
                        vid = item.get("vod_id")
                        if vid not in seen:
                            seen.add(vid)
                            items.append(item)
                items.sort(key=lambda x: str(x.get("vod_time") or ""), reverse=True)
                items = items[:LIMIT]
            else:
                items = collect(groups, ids)
            total = int(counts.get(source, {}).get(key, len(items)))
            write(os.path.join(OUT, source, f"{key}.json"), source, key, items, total, updated)
            for sub in cat.get("subs") or []:
                sids = source_ids(sub, source)
                if not sids:
                    continue
                sitems = collect(groups, sids)
                stotal = int(counts.get(source, {}).get(f"{key}-{sub.get('key')}", len(sitems)))
                write(os.path.join(OUT, source, f"{key}-{sub.get('key')}.json"),
                      source, f"{key}-{sub.get('key')}", sitems, stotal, updated)


if __name__ == "__main__":
    main()
