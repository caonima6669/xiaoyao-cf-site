#!/usr/bin/env python3
"""Shared source type-id -> (main category, subcategory) mapping.

The canonical table lives in scripts/catalog_type_map.json.  Old builds used
small per-script maps that silently dropped many type ids (especially the
ethics / trailer / commentary / short-drama ids).  This helper keeps a single
fallback rule set so the full crawl, catalog builder and list builder classify
the same way.
"""
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# 「电影解说 / 影视解说」类型 ID：全站统一屏蔽（入口、采集、目录/片库/详情/匹配全部剔除）
COMMENTARY_IDS = {
    "lz": {35},
    "ry": {35},
    "bf": {51},
    "jl": {121},
    "wj": {40},
}
COMMENTARY_RE = re.compile(r"解说|解說")
# 解说类视频标题（源站常把电影解说混进 4K电影/动漫/剧集/体育 等分类）
COMMENTARY_TITLE_RE = re.compile(
    r"电影解说|影视解说|(?:全集|全季|精彩|剧情|深度|完整版|速看)解说|"
    r"[\[\(【（](?!(?:官方|现场|中文|英文|原声|国语|粤语|赛事|足球|篮球|体育|大阳))[^\[\]\(\)【】（）0-9]{1,8}解说[\]\)】）]"
)
TYPE_MAP_PATH = os.path.join(ROOT, "scripts", "catalog_type_map.json")

# Explicit user/business overrides not present in the old table.
OVERRIDES = {
    # 优质(yy) 「福利」绑定到「伦理」
    "yy": {19: {"cat": "movie", "sub": "ethic"}},
}

try:
    with open(TYPE_MAP_PATH, encoding="utf-8") as _f:
        _DOC = json.load(_f)
    _MAP = _DOC.get("map") or {}
except Exception:
    _MAP = {}


def is_commentary(src, tid=0, type_name="", name=""):
    """Return True for 电影解说/影视解说 categories, rows and commentary-titled videos."""
    if COMMENTARY_RE.search(str(type_name or "")):
        return True
    if COMMENTARY_TITLE_RE.search(str(name or "")):
        return True
    try:
        tid = int(tid or 0)
    except (TypeError, ValueError):
        tid = 0
    return tid in (COMMENTARY_IDS.get(str(src or "")) or set())


def lookup(src, tid):
    """Return the configured dict for (src, tid), or None."""
    ov = (OVERRIDES.get(src) or {}).get(tid)
    if ov:
        return ov
    m = _MAP.get(src) or {}
    v = m.get(str(tid)) or m.get(tid)
    return v if isinstance(v, dict) and v.get("cat") else None


def classify_name(type_name):
    """Heuristic fallback for an unmapped type_id based on its real name."""
    n = re.sub(r"\s+", "", str(type_name or ""))
    if not n:
        return ("movie", "")
    if COMMENTARY_RE.search(n):
        return ("", "")
    if re.search(r"AI漫剧|AI动漫|AI短剧", n, re.I):
        return ("anime", "ai")
    if re.search(r"伦理|倫理|福利|情色|成人|三级|三級|理论片|理論片|两性", n):
        return ("movie", "ethic")
    if re.search(r"擦边剧|擦邊劇|擦边短剧|擦邊短劇|短剧|短劇|爽剧|爽劇|爽文|漫剧|女频|女頻|反转|反轉|重生|穿越|现代都市|腦洞|脑洞|女恋|闪婚|古装仙侠|年代", n):
        return ("short", "")
    if re.search(r"预告|預告", n):
        return ("movie", "")
    if re.search(r"动漫电影|動漫電影|动画电影|動畫電影|动漫電影|动画片电影", n):
        return ("movie", "animation")
    if re.search(r"纪录|記錄|科普", n):
        return ("doc", "")
    if re.search(r"动漫|動漫|动画|動畫|漫剧", n):
        return ("anime", "")
    if re.search(r"综艺|綜藝|演唱会|演唱會", n):
        return ("variety", "")
    if re.search(r"斯诺克|斯諾克|台球|撞球", n):
        return ("sports", "snooker")
    if re.search(r"足球", n):
        return ("sports", "football")
    if re.search(r"篮球", n):
        return ("sports", "basketball")
    if re.search(r"网球", n):
        return ("sports", "tennis")
    if re.search(r"体育|體育|赛事|賽事", n):
        return ("sports", "")
    if re.search(r"剧|劇|连续|連續", n):
        return ("tv", "")
    if re.search(r"电影|電影|片", n):
        return ("movie", "")
    # 优质(yy) 里 78~116 多为竖屏短视频/短剧类型
    return ("movie", "")


def is_sports(src, tid=0, type_name=""):
    """Return True for 体育类（足球/篮球/网球/斯诺克/体育赛事）——全站已下线体育分类，一律剔除。"""
    v = lookup(src, tid)
    if v:
        return v.get("cat") == "sports"
    cat, _sub = classify_name(type_name)
    return cat == "sports"


def classify(src, tid, type_name, name=""):
    """Return (cat, sub, mapped_from_table: bool).  Empty cat means blocked/skip."""
    if is_commentary(src, tid, type_name, name):
        return ("", "", False)
    v = lookup(src, tid)
    if v:
        cat = v.get("cat") or "movie"
        if cat == "sports":
            return ("", "", False)
        return (cat, v.get("sub") or "", True)
    cat, sub = classify_name(type_name)
    if cat == "sports":
        return ("", "", False)
    return (cat, sub, False)
