#!/usr/bin/env python3
"""Crawl the fifth VIP source (奥斯卡资源) into an isolated raw cache.

Source API: https://aosikazy.com/api.php/provide/vod/?ac=list (JSON detail endpoint: /api.php/provide/vod/)
The JSON detail endpoint is used for structured fields / play URLs.
If the current network cannot reach the origin, set VIP5_FETCH_PROXY to a
CORS-style proxy endpoint that accepts ?url=<encoded target> when needed.

Raw cache (resumable):  /home/user/xiaoyao-vip5-cache/raw/0001.json ...
Meta:                   /home/user/xiaoyao-vip5-cache/meta.json
Source categories:      /home/user/xiaoyao-vip5-cache/categories.json
"""
import argparse
import gzip
import json
import os
import random
import threading
import shutil
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone

DEFAULT_API_BASES = [
    "https://aosikazy.com/api.php/provide/vod/",
    "https://aosikazy6.com/api.php/provide/vod/",
    "https://aosikazy12.com/api.php/provide/vod/",
]
_env_api = (os.environ.get("VIP5_API_JSON") or "").strip()
API_JSONS = [x.strip() for x in _env_api.split(",") if x.strip()] if _env_api else DEFAULT_API_BASES[:]
API_JSON = API_JSONS[0]
PROXY = (os.environ.get("VIP5_FETCH_PROXY") or "").strip()
PAGE_SIZE = 100
WORKERS = int(os.environ.get("VIP5_WORKERS") or 6)
TIMEOUT = float(os.environ.get("VIP5_TIMEOUT") or 45)
from vip_inc import run_incremental
from vip_store import VipStore

CACHE_DIR = os.environ.get("VIP5_CACHE_DIR") or "/home/user/xiaoyao-vip5-cache"
RAW_DIR = os.path.join(CACHE_DIR, "raw")
META_PATH = os.path.join(CACHE_DIR, "meta.json")
CAT_PATH = os.path.join(CACHE_DIR, "categories.json")
CST = timezone(timedelta(hours=8))
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")

_tls = threading.local()


def session():
    s = getattr(_tls, "s", None)
    if s is None:
        s = urllib.request.build_opener()
        s.addheaders = [("User-Agent", UA), ("Accept", "*/*"), ("Accept-Encoding", "gzip")]
        _tls.s = s
    return s


def clip(v, n):
    return str(v or "").replace("\x00", "").strip()[:n]


def fit_id(raw):
    s = str(raw or "").strip()
    if not s:
        return None
    try:
        n = int(float(s))
    except Exception:
        return s[:64]
    if n <= 0:
        return None
    return n if n <= 9007199254740991 else s


def normalize(v):
    if not isinstance(v, dict):
        return None
    vid = fit_id(v.get("vod_id"))
    name = clip(v.get("vod_name"), 200)
    if vid is None or not name:
        return None
    try:
        tid = int(v.get("type_id") or 0)
    except Exception:
        tid = 0
    try:
        tid1 = int(v.get("type_id_1") or 0)
    except Exception:
        tid1 = 0
    pic = clip(v.get("vod_pic") or v.get("vod_pic_thumb") or "", 600)
    if pic.startswith("//"):
        pic = "https:" + pic
    return {
        "vod_id": vid,
        "type_id": tid,
        "type_id_1": tid1,
        "type_name": clip(v.get("type_name") or v.get("vod_class") or "", 60),
        "vod_name": name,
        "vod_pic": pic,
        "vod_year": clip(v.get("vod_year") or "", 12),
        "vod_area": clip(v.get("vod_area") or "", 60),
        "vod_lang": clip(v.get("vod_lang") or "", 40),
        "vod_remarks": clip(v.get("vod_remarks") or "", 160),
        "vod_time": clip(v.get("vod_time") or "", 40),
        "vod_play_from": clip(v.get("vod_play_from") or "", 2000),
        "vod_play_url": clip(v.get("vod_play_url") or "", 20000),
        "vod_douban_score": clip(v.get("vod_douban_score") or v.get("vod_score") or "", 12),
    }


def raw_path(pg):
    return os.path.join(RAW_DIR, f"{pg:04d}.json")


def choose_api():
    """Probe candidate source hosts and use the first healthy one (official + mirrors)."""
    global API_JSON
    for base in API_JSONS:
        try:
            qs = urllib.parse.urlencode({"ac": "detail", "pg": 1, "pagesize": PAGE_SIZE})
            target = base + "?" + qs
            if PROXY:
                sep = "&" if "?" in PROXY else "?"
                target = PROXY + sep + urllib.parse.urlencode({"url": target})
            raw = get_url(target, timeout=min(TIMEOUT, 15))
            d = json.loads(raw.decode("utf-8-sig", "replace"))
            if int(d.get("code") or 0) == 1 and isinstance(d.get("list"), list) and d.get("list"):
                API_JSON = base
                return True
        except Exception as e:
            print(f"[vip5] source probe failed {base}: {str(e)[:100]}", flush=True)
    return False


def fetch_url(pg):
    qs = urllib.parse.urlencode({"ac": "detail", "pg": pg, "pagesize": PAGE_SIZE})
    target = API_JSON + "?" + qs
    if PROXY:
        sep = "&" if "?" in PROXY else "?"
        return PROXY + sep + urllib.parse.urlencode({"url": target})
    return target


def get_url(url, timeout=45):
    r = session().open(url, timeout=timeout)
    data = r.read()
    if (r.headers.get("Content-Encoding") or "").lower() == "gzip":
        data = gzip.decompress(data)
    return data


def fetch_page(pg, force=False):
    path = raw_path(pg)
    if not force and os.path.exists(path):
        try:
            arr = json.load(open(path, encoding="utf-8"))
            if isinstance(arr, list) and arr:
                return {"pg": pg, "cached": True, "count": len(arr), "pagecount": 0, "total": 0}
        except Exception:
            try:
                os.remove(path)
            except OSError:
                pass
    last = ""
    for at in range(10):
        try:
            qs = urllib.parse.urlencode({"ac": "detail", "pg": pg, "pagesize": PAGE_SIZE})
            raw = get_url(fetch_url(pg), timeout=TIMEOUT)
            head = raw[:160].lstrip()
            if not (head.startswith(b"{") or head.startswith(b"\xef\xbb\xbf{")):
                raise RuntimeError("not json: " + head[:60].decode("utf-8", "replace"))
            d = json.loads(raw.decode("utf-8-sig", "replace"))
            if int(d.get("code") or 0) != 1 or not isinstance(d.get("list"), list):
                raise RuntimeError("bad response: " + str(d.get("msg") or "")[:80])
            items = [x for v in d.get("list") or [] if (x := normalize(v))]
            if not items:
                raise RuntimeError("empty page: total=" + str(d.get("total")))
            tmp = path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(items, f, ensure_ascii=False, separators=(",", ":"))
            os.replace(tmp, path)
            return {
                "pg": pg,
                "cached": False,
                "count": len(items),
                "pagecount": int(d.get("pagecount") or 0),
                "total": int(d.get("total") or 0),
                "limit": int(d.get("limit") or PAGE_SIZE),
            }
        except Exception as e:
            last = str(e)[:180]
            if at < 9:
                time.sleep(min(8.0, 0.7 + 0.5 * at + random.random() * 0.8))
    raise RuntimeError(f"page {pg} failed: {last}")


def scan_categories(pc):
    cats = {}
    for pg in range(1, pc + 1):
        p = raw_path(pg)
        try:
            arr = json.load(open(p, encoding="utf-8"))
        except Exception:
            continue
        for it in arr:
            tid = int(it.get("type_id") or 0)
            name = str(it.get("type_name") or "").strip()
            if tid > 0 and name:
                cats[tid] = name
    out = [{"id": k, "name": cats[k]} for k in sorted(cats)]
    tmp = CAT_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    os.replace(tmp, CAT_PATH)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true", help="re-fetch page 1 metadata and all missing pages")
    ap.add_argument("--force", action="store_true", help="re-fetch every raw page even if cached")
    ap.add_argument("--workers", type=int, default=WORKERS)
    a = ap.parse_args()
    os.makedirs(RAW_DIR, exist_ok=True)
    store = VipStore(CACHE_DIR)
    if store.is_complete() and not a.force:
        run_incremental("vip5", fetch_page, raw_path, META_PATH, store)
        return
    if choose_api():
        print(f"[vip5] source={API_JSON}", flush=True)
    else:
        print("[vip5] no healthy source host during probe; retrying primary", flush=True)

    first = fetch_page(1, force=a.force or a.refresh)
    pc = int(first.get("pagecount") or 0)
    total = int(first.get("total") or 0)
    if pc <= 0:
        old = {}
        if os.path.exists(META_PATH):
            old = json.load(open(META_PATH, encoding="utf-8"))
        pc = int(old.get("pagecount") or 1)
        total = int(old.get("total") or 0)
    stamp = datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00")
    meta = {
        "pagecount": pc,
        "pagesize": int(first.get("limit") or PAGE_SIZE),
        "total": total,
        "categories": [],
        "updated": stamp,
    }
    tmp = META_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    os.replace(tmp, META_PATH)
    print(f"[vip5] pagecount={pc} pagesize={meta['pagesize']} total={total} proxy={'yes' if PROXY else 'no'}", flush=True)

    todo = [pg for pg in range(2, pc + 1) if a.force or not os.path.exists(raw_path(pg))]
    print(f"[vip5] missing={len(todo)} workers={a.workers}", flush=True)
    done_now = 0
    total_done = pc - len(todo)
    left = todo
    for rnd in range(1, 8):
        if not left:
            break
        fails = []
        with ThreadPoolExecutor(max_workers=a.workers) as pool:
            futs = {pool.submit(fetch_page, pg, a.force): pg for pg in left}
            for fut in as_completed(futs):
                pg = futs[fut]
                try:
                    fut.result()
                    total_done += 1
                    done_now += 1
                    if done_now % 50 == 0:
                        print(f"[vip5] {total_done}/{pc} (round {rnd}, fails-so-far={len(fails)})", flush=True)
                except Exception as e:
                    fails.append((pg, str(e)[:160]))
        if fails:
            print(f"[vip5] round {rnd} failed {len(fails)}: {[p for p, _ in fails[:20]]}", flush=True)
            time.sleep(2.0 + rnd)
            left = [p for p, _ in fails]
        else:
            left = []
    if left:
        fail_path = os.path.join(CACHE_DIR, "fails.json")
        with open(fail_path, "w") as f:
            json.dump(left, f)
        raise SystemExit(f"[vip5] still missing {len(left)} pages: {left[:30]}")
    cats = scan_categories(pc)
    meta["categories"] = cats
    meta["updated"] = datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    os.replace(tmp, META_PATH)
    print(f"[vip5] crawl complete: {pc} pages, categories={len(cats)}: {[(c['id'], c['name']) for c in cats]}", flush=True)
    n_store = store.seed_from_raw(RAW_DIR)
    print(f"[vip5] store seeded: {n_store} items", flush=True)
    shutil.rmtree(RAW_DIR, ignore_errors=True)
    os.makedirs(RAW_DIR, exist_ok=True)


if __name__ == "__main__":
    main()
