#!/usr/bin/env python3
"""Crawl the VIP source into an isolated raw cache (no catalog merge).

Source API: https://api.weimizy.com/api.php/provide/vod/at/xml/
We use the JSON variant of the same API because it also carries play URLs.

Raw cache (resumable):  /home/user/xiaoyao-vip-cache/raw/0001.json ...
Meta:                   /home/user/xiaoyao-vip-cache/meta.json
Source categories:      /home/user/xiaoyao-vip-cache/categories.json
"""
import argparse
import json
import os
import random
import re
import threading
import shutil
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone

import requests

API_JSON = "https://api.weimizy.com/api.php/provide/vod/at/json/"
API_XML = "https://api.weimizy.com/api.php/provide/vod/at/xml/"
PAGE_SIZE = 100
WORKERS = int(os.environ.get("VIP_WORKERS") or 10)
from vip_inc import run_incremental
from vip_store import VipStore

CACHE_DIR = os.environ.get("VIP_CACHE_DIR") or "/home/user/xiaoyao-vip-cache"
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
        s = requests.Session()
        s.headers.update({"User-Agent": UA, "Accept": "*/*"})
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
        "vod_name": name,
        "type_id": tid,
        "type_id_1": tid1,
        "type_name": clip(v.get("type_name") or "", 60),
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


def fetch_page(pg, force=False):
    path = raw_path(pg)
    if not force and os.path.exists(path):
        try:
            arr = json.load(open(path, encoding="utf-8"))
            return {"pg": pg, "cached": True, "count": len(arr), "pagecount": 0, "total": 0}
        except Exception:
            try:
                os.remove(path)
            except OSError:
                pass
    last = ""
    for at in range(10):
        try:
            r = session().get(
                API_JSON,
                params={"ac": "detail", "pg": pg, "pagesize": PAGE_SIZE},
                timeout=28,
            )
            if r.status_code != 200:
                raise RuntimeError(f"HTTP {r.status_code}")
            raw = r.content
            head = raw[:120].lstrip()
            if not (head.startswith(b"{") or head.startswith(b"\xef\xbb\xbf{")):
                raise RuntimeError("not json: " + head[:50].decode("utf-8", "replace"))
            d = json.loads(raw.decode("utf-8-sig", "replace"))
            if int(d.get("code") or 0) != 1 or not isinstance(d.get("list"), list):
                raise RuntimeError("bad response: " + str(d.get("msg") or "")[:60])
            items = [x for v in d.get("list") or [] if (x := normalize(v))]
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
            last = str(e)[:160]
            if at < 9:
                time.sleep(min(4.0, 0.45 + 0.35 * at + random.random() * 0.4))
    raise RuntimeError(f"page {pg} failed: {last}")


def fetch_categories():
    last = ""
    for at in range(8):
        try:
            r = session().get(API_XML, params={"ac": "list", "pg": 1}, timeout=24)
            if r.status_code != 200:
                raise RuntimeError(f"HTTP {r.status_code}")
            text = r.content.decode("utf-8-sig", "replace")
            text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", text)
            text = re.sub(r"&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)", "&amp;", text)
            root = ET.fromstring(text)
            out = []
            for ty in root.findall("./class/ty"):
                try:
                    tid = int(ty.get("id") or 0)
                except Exception:
                    continue
                name = (ty.text or "").strip()
                if tid > 0 and name:
                    out.append({"id": tid, "name": name})
            if out:
                tmp = CAT_PATH + ".tmp"
                with open(tmp, "w", encoding="utf-8") as f:
                    json.dump(out, f, ensure_ascii=False, indent=1)
                os.replace(tmp, CAT_PATH)
                return out
            raise RuntimeError("empty class list")
        except Exception as e:
            last = str(e)[:160]
            if at < 7:
                time.sleep(0.6 + at * 0.3)
    print(f"[vip] category fetch failed: {last} (will derive from items)", flush=True)
    return []


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true", help="re-fetch page 1 metadata and all missing pages")
    ap.add_argument("--force", action="store_true", help="re-fetch every raw page even if cached")
    ap.add_argument("--workers", type=int, default=WORKERS)
    a = ap.parse_args()
    os.makedirs(RAW_DIR, exist_ok=True)
    store = VipStore(CACHE_DIR)
    if store.is_complete() and not a.force:
        run_incremental("vip", fetch_page, raw_path, META_PATH, store)
        return

    first = fetch_page(1, force=a.force or a.refresh)
    pc = int(first.get("pagecount") or 0)
    total = int(first.get("total") or 0)
    if pc <= 0:
        old = {}
        if os.path.exists(META_PATH):
            old = json.load(open(META_PATH, encoding="utf-8"))
        pc = int(old.get("pagecount") or 1)
        total = int(old.get("total") or 0)
    cats = fetch_categories()
    stamp = datetime.now(CST).strftime("%Y-%m-%dT%H:%M:%S+08:00")
    meta = {
        "pagecount": pc,
        "pagesize": int(first.get("limit") or PAGE_SIZE),
        "total": total,
        "categories": cats,
        "updated": stamp,
    }
    tmp = META_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    os.replace(tmp, META_PATH)
    print(f"[vip] pagecount={pc} pagesize={meta['pagesize']} total={total} categories={len(cats)}", flush=True)

    todo = [pg for pg in range(2, pc + 1) if a.force or not os.path.exists(raw_path(pg))]
    print(f"[vip] missing={len(todo)} workers={a.workers}", flush=True)
    done_now = 0
    total_done = pc - len(todo)
    left = todo
    for rnd in range(1, 5):
        if not left:
            break
        fails = []
        with ThreadPoolExecutor(max_workers=a.workers) as pool:
            futs = {pool.submit(fetch_page, pg, a.force): pg for pg in left}
            for fut in as_completed(futs):
                pg = futs[fut]
                try:
                    res = fut.result()
                    if not res.get("cached") or a.force:
                        pass
                    total_done += 1
                    done_now += 1
                    if done_now % 50 == 0:
                        print(f"[vip] {total_done}/{pc} (round {rnd}, fails-so-far={len(fails)})", flush=True)
                except Exception as e:
                    fails.append((pg, str(e)[:140]))
        if fails:
            print(f"[vip] round {rnd} failed {len(fails)}: {[p for p, _ in fails[:15]]}", flush=True)
            time.sleep(1.5 + rnd)
            left = [p for p, _ in fails]
        else:
            left = []
    if left:
        fail_path = os.path.join(CACHE_DIR, "fails.json")
        with open(fail_path, "w") as f:
            json.dump(left, f)
        raise SystemExit(f"[vip] still missing {len(left)} pages: {left[:20]}")
    print(f"[vip] crawl complete: {pc} pages", flush=True)
    n_store = store.seed_from_raw(RAW_DIR)
    print(f"[vip] store seeded: {n_store} items", flush=True)
    shutil.rmtree(RAW_DIR, ignore_errors=True)
    os.makedirs(RAW_DIR, exist_ok=True)


if __name__ == "__main__":
    main()