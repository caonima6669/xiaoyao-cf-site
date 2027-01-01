#!/usr/bin/env python3
"""Refresh the small first-screen JSON files with today's updates only.

Rules:
  - Only titles whose `vod_time` is today (Asia/Shanghai) are collected.
  - Pages are fetched newest-first and stop as soon as a page has no today
    items, so old catalog pages are never re-downloaded.
  - Existing items are updated in place by `vod_id`; no duplicates are added.
  - If nothing actually changed, no file is written and the workflow makes no
    commit.

Environment:
  MAX_PAGES=50         safety cap for pages fetched per source
  MAX_ITEMS=1000       soft cap for today's items collected per source
  DATA_DIR=data        output directory relative to the repo root
"""
import hashlib
import html as htmllib
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import type_rules  # noqa: E402
DATA = os.path.join(ROOT, os.environ.get("DATA_DIR") or "data")
MAX_PAGES = max(1, int(os.environ.get("MAX_PAGES") or "50"))
MAX_ITEMS = max(1, int(os.environ.get("MAX_ITEMS") or "1000"))
CST = timezone(timedelta(hours=8))
TODAY = datetime.now(CST).strftime("%Y-%m-%d")
# 只抓“当天”会漏掉前一天 22 点后到零点更新的片：回看最近 LOOKBACK_DAYS 天（按 vod_id 去重原地更新，重复抓不会产生重复条目）
LOOKBACK_DAYS = max(1, int(os.environ.get("LOOKBACK_DAYS") or "3"))
RECENT_DATES = {(datetime.now(CST) - timedelta(days=i)).strftime("%Y-%m-%d") for i in range(LOOKBACK_DAYS)}
STAMP = datetime.now(CST).strftime("%Y%m%d")
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")

LZ = "https://lzzyapi.com/api.php/provide/vod/from/lzm3u8/at/json/"
FF = "http://ffzy.tv/api.php/provide/vod/from/ffm3u8/at/json/"
YY = "https://api.yyzy-tv.vip/inc/ldg_api.php"
HY = "https://www.huyaapi.com/api.php/provide/vod/from/hym3u8/at/xml/"
# 直连上游。旧 /ry /bd /hh /sub 同源代理路径在 2026-12-15 门禁收紧后已 404，
# 不能再作为采集入口；GitHub Actions runner 在海外，可直连各上游。
RY = "https://cj.rycjapi.com/api.php/provide/vod/from/rym3u8/at/xml/"
BD = "https://api.apibdzy.com/api.php/provide/vod/at/xml/"
HH = "https://hhzyapi.com/api.php/provide/vod/from/hhm3u8/at/xml/"
SUB = "https://subocj.com/api.php/provide/vod/from/subm3u8/at/xml/"
# 全部线路直连上游，不走 Cloudflare 代理/请求
JY = "https://jyzyapi.com/provide/vod/from/jinyingm3u8/at/xml/"
BF = "https://apibfzy.com/api.php/provide/vod/at/xml/"
KC = "https://caiji.kuaichezy.top/api.php/provide/vod/from/kcm3u8/at/xml/"
MG = "https://caiji.mgzyapi.com/api.php/provide/vod/from/m3u8/at/xml/"
ZY = "https://360zyzz.com/api.php/seaxml/vod/at/xml"
JL = "https://api.juliang.live/api/provide/vod/"
MJ = "https://mujiziyuan00.com/api.php/provide/vod/"
YH = "https://api.apiyhzy.com/api.php/provide/vod/"
WJ = "https://api.wujinapi.me/api.php/provide/vod/from/wjm3u8/at/xmlsea/"
UK = "https://api.ukuapi88.com/api.php/provide/vod/from/ukm3u8/at/xml/"
GS = "https://api.guangsuapi.com/api.php/provide/vod/from/gsm3u8/at/xml/"

# 全站不屏蔽任何内容
BLOCK_WORDS = re.compile(r"(?!x)x")
BLOCK_IDS = {}
HY_TYPE_CAT = {
    3: "tv", 4: "tv", 5: "tv", 6: "tv", 7: "tv", 20: "tv", 28: "tv",
    9: "movie", 10: "movie", 11: "movie", 12: "movie", 13: "movie",
    14: "movie", 15: "movie", 16: "movie", 23: "movie", 31: "movie",
    38: "variety", 39: "variety", 40: "variety", 41: "variety",
    24: "anime", 25: "anime", 26: "anime", 50: "anime",
    42: "short", 43: "short", 44: "short", 45: "short", 46: "short",
    47: "short", 48: "short",
}
BD_TYPE_CAT = {
    6: "movie", 7: "movie", 8: "movie", 9: "movie", 10: "movie",
    11: "movie", 12: "movie", 39: "movie",
    13: "tv", 14: "tv", 15: "tv", 16: "tv", 17: "tv", 18: "tv",
    19: "tv", 23: "tv",
    25: "variety", 26: "variety", 27: "variety", 28: "variety",
    29: "anime", 30: "anime", 31: "anime",
    54: "short", 48: "sports",
}
HH_TYPE_CAT = {
    2: "movie", 9: "movie", 10: "movie", 11: "movie", 12: "movie",
    13: "movie", 14: "movie", 15: "movie", 23: "movie", 34: "movie",
    35: "movie", 36: "movie", 37: "movie", 39: "movie",
    3: "tv", 4: "tv", 5: "tv", 6: "tv", 7: "tv", 20: "tv", 28: "tv",
    27: "variety", 30: "variety", 31: "variety", 32: "variety", 33: "variety",
    24: "anime", 25: "anime", 26: "anime", 53: "anime",
    45: "short", 46: "short", 47: "short", 48: "short", 49: "short", 50: "short", 51: "short",
    40: "sports", 41: "sports", 42: "sports", 43: "sports", 44: "sports",
    16: "doc",
}
RY_TYPE_CAT = {
    6: "movie", 7: "movie", 8: "movie", 9: "movie", 10: "movie",
    11: "movie", 12: "movie", 20: "movie", 45: "movie", 47: "movie",
    13: "tv", 14: "tv", 15: "tv", 16: "tv", 21: "tv", 22: "tv",
    23: "tv", 24: "tv",
    25: "variety", 26: "variety", 27: "variety", 28: "variety",
    29: "anime", 30: "anime", 31: "anime", 32: "anime", 33: "anime",
    37: "sports", 38: "sports", 39: "sports",
    46: "short",
}
JY_TYPE_CAT = {
    2: "movie", 8: "movie", 9: "movie", 10: "movie", 11: "movie", 12: "movie", 13: "movie",
    14: "movie", 15: "movie",
    3: "tv", 4: "tv", 5: "tv", 6: "tv", 7: "tv", 20: "tv", 28: "tv",
    36: "variety", 37: "variety", 38: "variety", 39: "variety",
    23: "anime", 24: "anime", 25: "anime", 26: "anime", 48: "anime",
    40: "short", 41: "short", 42: "short", 43: "short", 44: "short",
    45: "short", 46: "short",
    29: "sports", 32: "sports", 33: "sports", 34: "sports", 35: "sports",
    16: "doc",
}
BF_TYPE_CAT = {
    20: "movie", 21: "movie", 22: "movie", 23: "movie", 24: "movie",
    25: "movie", 26: "movie", 27: "movie", 28: "movie", 29: "movie",
    30: "tv", 31: "tv", 32: "tv", 33: "tv", 34: "tv", 35: "tv",
    36: "tv", 37: "tv", 38: "tv",
    45: "variety", 46: "variety", 47: "variety", 48: "variety", 49: "variety",
    39: "anime", 40: "anime", 41: "anime", 42: "anime", 43: "anime",
    44: "anime", 50: "anime", 68: "anime",
    58: "short", 59: "short", 60: "short", 61: "short", 62: "short",
    63: "short", 64: "short", 65: "short", 66: "short",
    53: "sports", 54: "sports", 55: "sports", 56: "sports", 57: "sports",
}
KC_TYPE_CAT = {
    6: "movie", 7: "movie", 8: "movie", 9: "movie", 10: "movie",
    11: "movie", 12: "movie", 62: "movie", 70: "movie", 71: "movie",
    55: "movie", 56: "movie", 57: "movie", 58: "movie", 59: "movie", 60: "movie",
    13: "tv", 14: "tv", 15: "tv", 16: "tv", 17: "tv", 18: "tv",
    19: "tv", 23: "tv", 72: "tv",
    25: "variety", 26: "variety", 27: "variety", 28: "variety", 47: "variety",
    29: "anime", 30: "anime", 31: "anime", 39: "anime", 44: "anime",
    45: "anime", 63: "anime", 75: "anime",
    20: "doc", 74: "doc",
    54: "short", 64: "short", 65: "short", 66: "short", 67: "short",
    68: "short", 69: "short",
    49: "sports", 50: "sports",
}
MG_TYPE_CAT = {
    25: "movie", 26: "movie", 27: "movie", 28: "movie", 29: "movie",
    30: "movie", 31: "movie", 58: "movie", 61: "movie", 81: "movie",
    69: "movie", 70: "movie", 71: "movie", 83: "movie", 20: "movie",
    33: "tv", 34: "tv", 35: "tv", 36: "tv", 37: "tv", 38: "tv",
    39: "tv", 40: "tv", 82: "tv", 21: "tv",
    41: "variety", 42: "variety", 43: "variety", 44: "variety", 62: "variety", 22: "variety",
    45: "anime", 46: "anime", 47: "anime", 48: "anime", 49: "anime", 60: "anime", 72: "anime", 23: "anime",
    50: "short", 51: "short", 52: "short", 53: "short", 54: "short", 55: "short",
    56: "short", 57: "short", 59: "short", 63: "short", 76: "short", 77: "short",
    78: "short", 79: "short", 80: "short", 24: "short",
    64: "doc",
}
ZY_TYPE_CAT = {
    1: "movie", 5: "movie", 6: "movie", 7: "movie", 8: "movie", 9: "movie", 10: "movie", 11: "movie", 12: "movie", 20: "movie", 21: "movie", 22: "movie", 23: "movie", 24: "movie", 25: "movie", 26: "movie", 28: "movie", 43: "movie", 45: "movie",
    2: "tv", 13: "tv", 14: "tv", 15: "tv", 16: "tv", 30: "tv", 31: "tv", 32: "tv", 33: "tv",
    3: "variety", 34: "variety", 35: "variety", 36: "variety", 37: "variety",
    4: "anime", 29: "anime", 38: "anime", 39: "anime", 40: "anime",
    27: "doc",
    17: "sports", 18: "sports", 41: "sports", 42: "sports",
    46: "short", 47: "short", 48: "short", 49: "short", 50: "short", 51: "short", 52: "short", 53: "short",
}
CATS = ("movie", "tv", "variety", "anime", "short", "doc", "sports")


def get(url, timeout=35, retries=2, extra_headers=None):
    last = None
    for attempt in range(retries + 1):
        try:
            headers = {"User-Agent": UA, "Accept": "*/*", "Referer": "https://www.yyzy-tv.vip/"}
            if extra_headers:
                headers.update(extra_headers)
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
            if attempt < retries:
                time.sleep(1.0 + attempt * 2.0)
    raise last


def s(v, limit):
    return str(v or "").replace("\x00", "").strip()[:limit]


def item_date(value):
    """Return YYYY-MM-DD from the API's vod_time/last field."""
    text = str(value or "").strip()
    m = re.match(r"(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})", text)
    if not m:
        return ""
    return f"{int(m.group(1)):04d}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"


def classify(name):
    text = str(name or "")
    if re.search(r"短剧", text):
        return "short"
    if re.search(r"动漫|动画|漫剧", text):
        return "anime"
    if re.search(r"综艺", text):
        return "variety"
    if re.search(r"纪录|记录", text):
        return ""
    if re.search(r"福利|擦边|擦邊|伦理|倫理", text):
        return "movie"
    if re.search(r"剧|连续", text):
        return "tv"
    if re.search(r"电影|片", text):
        return "movie"
    return ""


SUB_TYPE_CAT = {
    1: "movie", 6: "movie", 7: "movie", 8: "movie", 9: "movie",
    10: "movie", 11: "movie", 12: "movie", 13: "movie",
    2: "tv", 14: "tv", 15: "tv", 16: "tv", 17: "tv", 18: "tv", 20: "tv", 21: "tv",
    3: "anime", 24: "anime", 25: "anime", 26: "anime", 45: "anime",
    4: "variety", 33: "variety", 34: "variety", 35: "variety", 36: "variety",
    5: "doc",
    27: "short", 37: "short", 38: "short", 39: "short", 40: "short",
    41: "short", 42: "short", 43: "short",
    23: "sports", 29: "sports", 30: "sports", 31: "sports", 32: "sports",
}

def category(item):
    src = item.get("source")
    try:
        tid = int(item.get("type_id") or 0)
    except (TypeError, ValueError):
        tid = 0
    if type_rules.is_commentary(src, tid, item.get("type_name"), item.get("vod_name")):
        return ""
    if type_rules.is_sports(src, tid, item.get("type_name")):
        return ""
    cat, _sub, _mapped = type_rules.classify(src, tid, item.get("type_name"), item.get("vod_name"))
    if cat:
        return cat
    c = classify(item.get("type_name"))
    if c:
        return c
    try:
        return {1: "movie", 2: "tv", 3: "variety", 4: "anime"}.get(int(item.get("type_id_1") or 0), "")
    except (TypeError, ValueError):
        return ""


def item_from_json(v, source):
    name = s(v.get("vod_name"), 120)
    try:
        vid = int(v.get("vod_id"))
    except (TypeError, ValueError):
        return None
    if not vid or not name:
        return None
    try:
        tid = int(v.get("type_id") or 0)
        tid1 = int(v.get("type_id_1") or 0)
    except (TypeError, ValueError):
        tid, tid1 = 0, 0
    type_name = s(v.get("type_name"), 60)
    if type_rules.is_commentary(source, tid, type_name, name):
        return None
    if type_rules.is_sports(source, tid, type_name):
        return None
    pic = s(v.get("vod_pic"), 500)
    if pic.startswith("//"):
        pic = "https:" + pic
    return {
        # 超长 id 超过 JS 安全整数：以字符串写入静态 JSON，避免浏览器丢精度
        "vod_id": str(vid) if vid > 9007199254740991 else vid,
        "vod_name": name,
        "vod_sub": s(v.get("vod_sub"), 120),
        "vod_pic": pic,
        "type_id": tid,
        "type_id_1": tid1,
        "type_name": type_name,
        "vod_year": s(v.get("vod_year"), 12),
        "vod_area": s(v.get("vod_area"), 40),
        "vod_lang": s(v.get("vod_lang"), 30),
        "vod_remarks": s(v.get("vod_remarks"), 120),
        "vod_time": s(v.get("vod_time"), 40),
        "vod_score": s(v.get("vod_douban_score") or v.get("vod_score"), 12),
        "vod_play_from": s(v.get("vod_play_from"), 20000),
        "vod_play_url": s(v.get("vod_play_url"), 20000),
        "source": source,
    }


def yy_item(node, source):
    def t(tag):
        el = node.find(tag)
        return (el.text or "").strip() if el is not None and el.text else ""
    dds = node.findall("./dl/dd")
    raw = {
        "vod_id": t("id"),
        "vod_name": t("name"),
        "vod_sub": t("subname"),
        "vod_pic": t("pic"),
        "type_id": t("tid"),
        "type_id_1": "0",
        "type_name": t("type"),
        "vod_year": t("year"),
        "vod_area": t("area"),
        "vod_lang": t("lang"),
        "vod_remarks": t("note"),
        "vod_time": t("last"),
        "vod_douban_score": t("score"),
        "vod_play_from": "$$$".join((dd.get("flag") or "line").strip() for dd in dds),
        "vod_play_url": "$$$".join((dd.text or "").strip() for dd in dds),
    }
    return item_from_json(raw, source)


CURSORS_PATH = os.environ.get("UPDATE_CURSORS_PATH") or os.path.join(ROOT, "manifests", "update_cursors.json")


def load_cursors():
    try:
        with open(CURSORS_PATH, encoding="utf-8") as f:
            doc = json.load(f)
        srcs = doc.get("sources") if isinstance(doc, dict) else None
        return srcs if isinstance(srcs, dict) else {}
    except Exception:  # noqa: BLE001
        return {}


_PENDING_CURSORS = None


def save_cursors(srcs):
    if not srcs:
        return
    os.makedirs(os.path.dirname(CURSORS_PATH), exist_ok=True)
    tmp = CURSORS_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({"v": 1, "sources": srcs}, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    os.replace(tmp, CURSORS_PATH)


def commit_cursors():
    """只有整条更新链全部成功才落盘水位；中途失败保留旧水位，下一轮会重抓这些新条目。"""
    global _PENDING_CURSORS
    if _PENDING_CURSORS is not None:
        save_cursors(_PENDING_CURSORS)
        _PENDING_CURSORS = None


def _play_hash(it):
    h = hashlib.md5(str(it.get("vod_play_url") or "").encode("utf-8", "ignore")).hexdigest()
    return h[:8]


def _fingerprint(it):
    return (str(it.get("vod_id") or ""), str(it.get("vod_time") or ""),
            str(it.get("vod_remarks") or ""), _play_hash(it))


def _cursor_lookup(entry):
    out = {}
    for row in (entry or {}).get("ids") or []:
        if not isinstance(row, (list, tuple)) or len(row) < 2:
            continue
        row = list(row) + [""] * (4 - len(row))
        out[str(row[0])] = (str(row[1] or ""), str(row[2] or ""), str(row[3] or ""))
    return out


def _cursor_cutoff(entry):
    times = []
    for row in (entry or {}).get("ids") or []:
        if isinstance(row, (list, tuple)) and len(row) >= 2 and row[1]:
            times.append(str(row[1]))
    return min(times) if times else ""


def _pick_candidates(batch, lookup, cutoff, pg=1):
    """只收真正新增/变化的条目；老片中未变化的忽略，避免每次把首页老片重复送下去。

    边界取上一轮首页最早的时间：新条目时间不早于边界就收；首页再保留近期日期兜底（源站时间格式异常时）。
    """
    fresh = []
    for it in batch:
        vid, t, r, ph = _fingerprint(it)
        old = lookup.get(vid)
        if old is not None:
            if old == (t, r, ph):
                continue
            fresh.append(it)
        else:
            if (cutoff and t >= cutoff) or (pg == 1 and item_date(t) in RECENT_DATES):
                fresh.append(it)
    return fresh


def _fetch_head(source, cursor_entry, fetch_page):
    """从最新页往后抓，直到连续两页没有新增/变化条目；抓满上限未到边界时不推进水位。"""
    fresh = []
    total = 0
    lookup = _cursor_lookup(cursor_entry)
    cutoff = _cursor_cutoff(cursor_entry)
    miss = 0
    complete = False
    failed = False
    top_batch = None
    for pg in range(1, MAX_PAGES + 1):
        try:
            batch, pg_total = fetch_page(pg)
        except Exception as e:  # noqa: BLE001
            print(f"{source} page {pg} failed: {e}", file=sys.stderr)
            failed = True
            break
        if pg_total:
            total = int(pg_total)
        if pg == 1:
            top_batch = batch
        if not batch:
            if pg == 1:
                failed = True
            else:
                complete = True
            break
        if lookup:
            page_items = _pick_candidates(batch, lookup, cutoff, pg)
            label = "new/chg"
        else:
            page_items = [it for it in batch if item_date(it.get("vod_time")) in RECENT_DATES]
            label = "today"
        print(f"{source} page {pg}: {len(batch)} items, {len(page_items)} {label}", file=sys.stderr)
        if not page_items:
            # 排序偶发异常/置顶旧片时，再看一页确认没有新条目才停
            miss += 1
            if miss >= 2:
                complete = True
                break
            continue
        miss = 0
        fresh.extend(page_items)
        if len(fresh) >= MAX_ITEMS:
            break
    else:
        complete = False
    entry = None
    if complete and not failed and top_batch:
        entry = {"ids": [list(_fingerprint(it)) for it in top_batch]}
    return fresh, total, entry, complete


def fetch_json_today(api, source, cursor_entry=None):
    def fetch_page(pg):
        url = api + "?" + urllib.parse.urlencode({"ac": "videolist", "pg": pg, "pagesize": 100})
        doc = json.loads(get(url).decode("utf-8", "replace"))
        batch = [it for v in (doc.get("list") or []) if (it := item_from_json(v, source))]
        return batch, int(doc.get("total") or 0)
    return _fetch_head(source, cursor_entry, fetch_page)


def fetch_xml_today(api, source, cursor_entry=None):
    def fetch_page(pg):
        params = {"ac": "videolist", "pg": pg, "pagesize": 100}
        if source == "mj":
            params["at"] = "xml"
        url = api + "?" + urllib.parse.urlencode(params)
        root = ET.fromstring(get(url))
        lst = root.find("./list")
        total = int((lst.get("recordcount") if lst is not None else 0) or 0)
        nodes = root.findall(".//video")
        batch = [it for node in nodes if (it := yy_item(node, source))]
        return batch, total
    return _fetch_head(source, cursor_entry, fetch_page)


def _yy_get_xml(api, params, tries=8):
    """yy 接口 503/超时很频繁（实测成功率只有 ~25%），单独加大重试次数（单次超时压短、退避压短）。"""
    last = None
    for i in range(tries):
        try:
            return ET.fromstring(get(api + "?" + urllib.parse.urlencode(params), timeout=15, retries=0))
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(min(0.3 + i * 0.4, 2.0))
    raise last


def fetch_yy_today(api, source):
    """yy（优质）的接口默认按 id 升序返回（第 1 页是 2022/2023 的老片），
    不能用「最新在前、遇到非今天就停」的翻页法。它支持 h=N（最近 N 小时有更新的），
    用 h=N 拉最近 LOOKBACK_DAYS 天有更新的条目，再按 RECENT_DATES 过滤。"""
    fresh = []
    total = 0
    base = {"ac": "videolist", "pagesize": 100, "h": 24 * LOOKBACK_DAYS}
    try:
        root = _yy_get_xml(api, dict(base, pg=1), tries=12)
    except Exception as e:  # noqa: BLE001
        print(f"{source} h24 page 1 failed: {e}", file=sys.stderr)
        return fresh, total, None, False
    lst = root.find("./list")
    total = int((lst.get("recordcount") if lst is not None else 0) or 0)
    pagecount = int((lst.get("pagecount") if lst is not None else 0) or 1)

    def collect(r, pg):
        nodes = r.findall(".//video")
        batch = [it for node in nodes if (it := yy_item(node, source))]
        today_items = [it for it in batch if item_date(it.get("vod_time")) in RECENT_DATES]
        print(f"{source} h24 page {pg}: {len(batch)} items, {len(today_items)} today", file=sys.stderr)
        fresh.extend(today_items)

    collect(root, 1)
    pending = list(range(2, min(pagecount, MAX_PAGES) + 1))
    for pass_no in (1, 2):
        nxt = []
        for pg in pending:
            if len(fresh) >= MAX_ITEMS:
                break
            try:
                collect(_yy_get_xml(api, dict(base, pg=pg), tries=8 if pass_no == 1 else 14), pg)
            except Exception as e:  # noqa: BLE001
                print(f"{source} h24 page {pg} failed (pass {pass_no}): {e}", file=sys.stderr)
                if pass_no == 1:
                    nxt.append(pg)
        pending = nxt
        if not pending:
            break
    return fresh, total, None, True


def load(name, default):
    path = os.path.join(DATA, name)
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def write(name, obj):
    path = os.path.join(DATA, name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def dedupe_sort(items, limit):
    seen = set()
    out = []
    for it in items:
        key = it.get("vod_id")
        if key in seen:
            continue
        seen.add(key)
        out.append(it)
    out.sort(key=lambda x: str(x.get("vod_time") or ""), reverse=True)
    return out[:limit]


def same(a, b):
    return json.dumps(a, ensure_ascii=False, sort_keys=True, separators=(",", ":")) == \
        json.dumps(b, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def update_latest(source, fresh, total):
    old = load(f"latest18-{source}.json", {})
    old_items = list(old.get("items") or [])
    merged = dedupe_sort(list(fresh) + old_items, 18)
    if same(merged, old_items) and int(total or old.get("total") or 0) == int(old.get("total") or 0):
        return False
    write(f"latest18-{source}.json", {
        "updated": STAMP,
        "total": total or int(old.get("total") or 0),
        "items": merged,
    })
    return True


def update_home(source, fresh):
    old = load(f"home-{source}.json", {})
    old_cats = old.get("cats") or {}
    cats = dict(old_cats)
    changed = False
    for cat in CATS:
        new_items = [it for it in fresh if category(it) == cat]
        if not new_items:
            continue
        merged = dedupe_sort(new_items + list(old_cats.get(cat) or []), 18)
        if not same(merged, old_cats.get(cat) or []):
            cats[cat] = merged
            changed = True
    if not changed:
        return False
    write(f"home-{source}.json", {
        "updated": STAMP,
        "source": source,
        "cats": cats,
    })
    return True


CATALOG_SOURCE_ORDER = ["lz", "ff", "hy", "ry", "bd", "hh", "jy", "yy", "sub", "bf", "kc", "mg", "zy", "jl", "mj", "yh", "wj", "uk", "gs"]
CATALOG_SOURCE_BIT = {"lz": 1, "ff": 2, "hy": 4, "ry": 8, "bd": 16, "hh": 32, "jy": 64, "yy": 128, "sub": 256, "bf": 512, "kc": 1024, "mg": 2048, "zy": 4096, "jl": 8192, "mj": 16384, "yh": 32768, "wj": 65536, "uk": 131072, "gs": 262144}
CATALOG_TYPE_MAP_PATH = os.path.join(ROOT, "scripts", "catalog_type_map.json")


def catalog_title_key(name):
    t = re.sub(r"\s+", "", name or "")
    t = re.sub(r"[《》【】\[\]（）()·•.,，。:：!！?？'\"“”‘’\-_/\\|]", "", t)
    return t.lower()


def catalog_classify(src, tid, tname, name=""):
    t = tname or ""
    if type_rules.is_commentary(src, tid, t, name):
        return ""
    if type_rules.is_sports(src, tid, t):
        return ""
    cat, _sub, _mapped = type_rules.classify(src, tid, t, name)
    if cat:
        return cat
    if re.search(r"足球|篮球|网球|斯诺克|台球|体育", t):
        return "sports"
    if re.search(r"短剧", t):
        return "short"
    if re.search(r"动漫|动画|漫剧", t):
        return "anime"
    if re.search(r"综艺", t):
        return "variety"
    if re.search(r"纪录|记录", t):
        return "doc"
    if re.search(r"福利|擦边|擦邊|伦理|倫理", t):
        return "movie"
    if re.search(r"剧|连续", t):
        return "tv"
    if re.search(r"电影|片", t):
        return "movie"
    return "movie"


def catalog_episodes(it):
    best = 0
    raw = it.get("vod_play_url") or ""
    if isinstance(raw, str) and raw:
        for group in raw.split("$$$"):
            cnt = sum(1 for seg in group.split("#") if seg.strip())
            if cnt > best:
                best = cnt
    if best <= 0:
        rem = str(it.get("vod_remarks") or "")
        m = re.search(r"(?:更新至|更新到|全|共)\s*第?\s*(\d+)\s*集?", rem)
        if not m:
            m = re.search(r"第\s*(\d+)\s*集", rem)
        if m:
            best = int(m.group(1))
    return best if best > 0 else 0


def catalog_year_num(year):
    m = re.match(r"(\d{4})", str(year or ""))
    return int(m.group(1)) if m else 0


def update_catalog(fresh_by_source):
    """在每日采集后顺带把新片增量写进本地搜索目录（data/catalog）。

    目录条目格式与 build_catalog_index.py 完全一致：[vod_id, 片名, 年份, 子分类索引, 线路索引, 集数, 线路位图]。
    同片名+年份按线路优先级保留一份；已有条目只做补全/高优先级替换，不重复添加。
    """
    meta_path = os.path.join(DATA, "catalog", "index.json")
    if not os.path.exists(meta_path):
        return False
    try:
        meta = load("catalog/index.json", None)
        tmap = json.load(open(CATALOG_TYPE_MAP_PATH, encoding="utf-8")).get("map", {})
    except Exception:
        return False
    if not meta:
        return False

    docs = {}
    lookup = {}
    changed_cats = set()
    for source, fresh in fresh_by_source.items():
        if not fresh:
            continue
        smap = tmap.get(source, {})
        rank_new = CATALOG_SOURCE_ORDER.index(source) if source in CATALOG_SOURCE_ORDER else 99
        for it in fresh:
            tid = str(int(it.get("type_id") or 0))
            mapping = smap.get(tid)
            if mapping:
                cat = mapping.get("cat") or ""
                subkey = mapping.get("sub") or ""
                if cat == "sports":
                    continue
            else:
                cat, subkey, _mapped = type_rules.classify(source, int(tid or 0), it.get("type_name"), it.get("vod_name"))
            if not cat or cat == "sports":
                continue
            if cat not in docs:
                doc = load(f"catalog/{cat}.json", None)
                if not doc:
                    continue
                docs[cat] = doc
                lookup[cat] = {}
                for idx, row in enumerate(doc.get("items") or []):
                    lookup[cat][catalog_title_key(row[1]) + "|" + str(row[2] or "")] = idx
            doc = docs[cat]
            name = str(it.get("vod_name") or "").replace("\x00", "")
            for _ in range(3):
                un = htmllib.unescape(name)
                if un == name:
                    break
                name = un
            name = name.strip()
            if not name:
                continue
            year = str(it.get("vod_year") or "").strip()[:10]
            key = catalog_title_key(name) + "|" + year
            try:
                vid = int(it.get("vod_id"))
            except (TypeError, ValueError):
                continue
            items = doc.setdefault("items", [])
            subs = doc.get("subs") or []
            sub_idx = -1
            if subkey:
                for i, sub in enumerate(subs):
                    if sub.get("key") == subkey:
                        sub_idx = i
                        break
            srcs = doc.setdefault("sources", [])
            if source not in srcs:
                srcs.append(source)
            src_idx = srcs.index(source)
            bit = CATALOG_SOURCE_BIT.get(source, 1 << 30)
            episodes = catalog_episodes(it)
            row = [vid, name, year, sub_idx, src_idx, episodes, bit]
            old_idx = lookup[cat].get(key)
            if old_idx is not None:
                old = items[old_idx]
                old_src = srcs[old[4]] if isinstance(old[4], int) and 0 <= old[4] < len(srcs) else ""
                old_rank = CATALOG_SOURCE_ORDER.index(old_src) if old_src in CATALOG_SOURCE_ORDER else 99
                old_mask = int(old[6]) if len(old) > 6 and old[6] else (CATALOG_SOURCE_BIT.get(old_src, 0) if old_src in CATALOG_SOURCE_ORDER else 0)
                merged_mask = old_mask | bit
                old_ep = int(old[5]) if len(old) > 5 and old[5] else 0
                merged_ep = episodes if (episodes and rank_new <= old_rank) else (old_ep or episodes)
                if rank_new < old_rank or (rank_new == old_rank and old[:3] != row[:3]):
                    row[5] = merged_ep or old_ep
                    row[6] = merged_mask
                    items[old_idx] = row
                    changed_cats.add(cat)
                elif len(old) < 7 or merged_mask != old_mask or (episodes and not old_ep):
                    while len(old) < 7:
                        old.append(0)
                    old[6] = merged_mask
                    if episodes and not old[5]:
                        old[5] = episodes
                        merged_ep = episodes
                    changed_cats.add(cat)
                continue
            items.append(row)
            lookup[cat][key] = len(items) - 1
            changed_cats.add(cat)

    if not changed_cats:
        return False

    meta_changed = False
    cat_meta = {c.get("key"): c for c in (meta.get("categories") or [])}
    for cat in changed_cats:
        doc = docs[cat]
        items = doc.get("items") or []
        items.sort(key=lambda r: (-catalog_year_num(r[2]), str(r[1] or "")))
        subs = doc.get("subs") or []
        counts = [0] * len(subs)
        for row in items:
            si = row[3] if len(row) > 3 else -1
            if isinstance(si, int) and 0 <= si < len(counts):
                counts[si] += 1
        for i, sub in enumerate(subs):
            sub["count"] = counts[i]
        doc["count"] = len(items)
        write(f"catalog/{cat}.json", doc)
        cm = cat_meta.get(cat)
        if cm is not None:
            cm["count"] = len(items)
            cm["bytes"] = os.path.getsize(os.path.join(DATA, "catalog", f"{cat}.json"))
            cm["subs"] = [[s.get("key"), s.get("name"), s.get("count", 0)] for s in subs]
            meta_changed = True
    if meta_changed:
        meta["updated"] = STAMP
        meta["total"] = sum(int(c.get("count") or 0) for c in (meta.get("categories") or []))
        write("catalog/index.json", meta)
        try:
            scripts_dir = os.path.join(ROOT, "scripts")
            if scripts_dir not in sys.path:
                sys.path.insert(0, scripts_dir)
            from build_catalog_search import build_search_index
            # 当天新片的 pic（runner 上没有 detail 仓，旧片海报由 build_search_index 从旧分片继承）
            overrides = {}
            for source, fresh in fresh_by_source.items():
                for it in fresh or []:
                    vid = it.get("vod_id")
                    pic = str(it.get("vod_pic") or "").strip()
                    if vid is None or not pic:
                        continue
                    if pic.startswith("//"):
                        pic = "https:" + pic
                    overrides[str(source) + "|" + str(vid)] = pic
            build_search_index(os.path.join(DATA, "catalog"), pic_overrides=overrides)
        except Exception as e:  # noqa: BLE001
            print(f"catalog: search index rebuild skipped ({e})", file=sys.stderr)
    return meta_changed


def main(save=True):
    global _PENDING_CURSORS
    overall = False
    fresh_by_source = {}
    _PENDING_CURSORS = None
    cursors = load_cursors()
    cursors_dirty = False
    sources = {"lz": "json", "ff": "json", "yy": "xml", "hy": "xml", "ry": "xml", "bd": "xml", "hh": "xml", "sub": "xml", "jy": "xml", "bf": "xml", "kc": "xml", "mg": "xml", "zy": "xml", "jl": "json", "mj": "xml", "yh": "json", "wj": "xml", "uk": "xml", "gs": "xml"}
    for source, kind in sources.items():
        try:
            if source == "yy":
                fresh, total, new_cursor, _complete = fetch_yy_today(YY, source)
            else:
                entry = cursors.get(source)
                if kind == "json":
                    fresh, total, new_cursor, _complete = fetch_json_today({"lz": LZ, "ff": FF, "jl": JL, "yh": YH}[source], source, entry)
                else:
                    fresh, total, new_cursor, _complete = fetch_xml_today({"hy": HY, "ry": RY, "bd": BD, "hh": HH, "sub": SUB, "jy": JY, "bf": BF, "kc": KC, "mg": MG, "zy": ZY, "mj": MJ, "wj": WJ, "uk": UK, "gs": GS}[source], source, entry)
                if new_cursor is not None and cursors.get(source) != new_cursor:
                    cursors[source] = new_cursor
                    cursors_dirty = True
            if not fresh:
                print(f"{source}: no updates today ({TODAY}), nothing to do", file=sys.stderr)
                continue
            latest_changed = False  # 站点没有 latest18-*.json，只更 home + catalog/search
            home_changed = update_home(source, fresh)
            fresh_by_source[source] = fresh
            overall = overall or latest_changed or home_changed
            print(f"{source}: today={len(fresh)}, latest_changed={latest_changed}, home_changed={home_changed}", file=sys.stderr)
        except Exception as e:  # noqa: BLE001
            print(f"{source}: skipped ({e})", file=sys.stderr)
    if cursors_dirty:
        _PENDING_CURSORS = cursors
        if save:
            save_cursors(cursors)
            _PENDING_CURSORS = None
    catalog_changed = update_catalog(fresh_by_source)
    if catalog_changed:
        print("catalog: local search catalog updated", file=sys.stderr)
        overall = True
    if not overall:
        print("No changes at all; no commit needed.", file=sys.stderr)
    return fresh_by_source


if __name__ == "__main__":
    main()
