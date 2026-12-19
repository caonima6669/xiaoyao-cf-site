#!/usr/bin/env python3
"""Merge crawled type stats into scripts/catalog_type_map.json and regenerate
the full type-id lists embedded in assets/js/config.js.

Run after full crawl (reads data/pages/<src>-types.json).
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import type_rules  # noqa: E402

TYPE_MAP_PATH = os.path.join(ROOT, "scripts", "catalog_type_map.json")
CONFIG_PATH = os.path.join(ROOT, "assets", "js", "config.js")
SOURCES = ["lz", "ff", "yy", "hy", "ry", "bd", "hh", "sub", "jy", "bf", "kc", "mg", "zy"]

OVERRIDES = {
    ("yy", 19): ("movie", "ethic"),   # 优质（yy）福利 -> 伦理
    ("yy", 93): ("movie", ""),
    ("yy", 94): ("sports", ""),
    ("yy", 95): ("anime", ""),
    ("yy", 118): ("short", ""),
    ("bd", 54): ("anime", "ai"),        # 百度 ai短剧 -> AI漫剧
    ("hy", 1): ("tv", ""),
    ("hy", 2): ("movie", ""),
    ("hy", 31): ("movie", ""),
    ("hy", 34): ("sports", "snooker"),
    ("hy", 35): ("sports", ""),
    ("hy", 49): ("short", ""),
    ("hh", 2): ("movie", ""),
    ("hh", 27): ("variety", ""),
    ("hh", 39): ("movie", ""),
    ("hh", 43): ("sports", "snooker"),
    ("hh", 44): ("sports", ""),
    ("hh", 52): ("short", ""),
    ("jy", 31): ("movie", ""),
    ("jy", 34): ("sports", "snooker"),
    ("jy", 35): ("sports", ""),
    ("jy", 47): ("short", ""),
    ("ry", 1): ("movie", ""),
    ("ry", 3): ("variety", ""),
    ("ry", 35): ("movie", ""),
    ("ry", 45): ("movie", ""),
    ("ry", 40): ("sports", "snooker"),
    ("sub", 28): ("movie", ""),
    ("sub", 31): ("sports", "snooker"),
    ("sub", 32): ("sports", ""),
    ("sub", 44): ("short", ""),
    ("lz", 1): ("movie", ""),
    ("lz", 2): ("tv", ""),
    ("lz", 3): ("variety", ""),
    ("lz", 4): ("anime", ""),
    ("lz", 35): ("movie", ""),
    ("lz", 45): ("movie", ""),
    ("ff", 35): ("movie", ""),
    ("ff", 45): ("movie", ""),
    ("bf", 51): ("movie", ""),
    ("bf", 52): ("movie", ""),
}


def main():
    doc = json.load(open(TYPE_MAP_PATH, encoding="utf-8"))
    tmap = doc.setdefault("map", {})
    all_names = {}
    for src in SOURCES:
        sp = os.path.join(ROOT, "data", "pages", f"{src}-types.json")
        if not os.path.exists(sp):
            continue
        stats = json.load(open(sp, encoding="utf-8"))
        names = stats.get("names") or {}
        counts = stats.get("counts") or {}
        all_names[src] = names
        smap = tmap.setdefault(src, {})
        for tid_s, tname in names.items():
            try:
                tid = int(tid_s)
            except ValueError:
                continue
            if tid == 0:
                # 0 = 上游未分类占位：不入类型表（不参与分类 id 过滤），由 type_rules 兜底归 movie
                continue
            if (src, tid) in OVERRIDES:
                cat, sub = OVERRIDES[(src, tid)]
            else:
                old = smap.get(str(tid))
                if isinstance(old, dict) and old.get("cat"):
                    cat, sub = old.get("cat"), old.get("sub") or ""
                else:
                    cat, sub = type_rules.classify_name(tname)
            smap[str(tid)] = {"cat": cat, "sub": sub}
        # yy 78~116 除 94 体育外均为竖屏短视频/短剧类型
        if src == "yy":
            for tid in range(78, 117):
                if tid == 94 or str(tid) not in names:
                    continue
                if (src, tid) in OVERRIDES:
                    continue
                # 漫剧类归动漫 AI/漫剧，其余短剧
                nm = names.get(str(tid), "")
                if re.search(r"漫剧|动漫|动画", nm):
                    smap[str(tid)] = {"cat": "anime", "sub": ""}
                else:
                    smap[str(tid)] = {"cat": "short", "sub": ""}
    # ensure every override exists even if stats missing
    for (src, tid), (cat, sub) in OVERRIDES.items():
        tmap.setdefault(src, {})[str(tid)] = {"cat": cat, "sub": sub}
    json.dump(doc, open(TYPE_MAP_PATH, "w", encoding="utf-8"), ensure_ascii=False, indent=2)

    # Build TYPE_IDS_FULL from map
    cats = doc.get("categories") or []
    full = {}
    for c in cats:
        key = c["key"]
        ids = {src: [] for src in SOURCES}
        subs = {s["key"]: {src: [] for src in SOURCES} for s in (c.get("subs") or [])}
        for src in SOURCES:
            for tid_s, m in (tmap.get(src) or {}).items():
                if not isinstance(m, dict) or m.get("cat") != key:
                    continue
                try:
                    tid = int(tid_s)
                except ValueError:
                    continue
                ids[src].append(tid)
                sub = m.get("sub") or ""
                if sub in subs:
                    subs[sub][src].append(tid)
        for src in SOURCES:
            ids[src] = sorted(set(ids[src]))
            for sk in subs:
                subs[sk][src] = sorted(set(subs[sk][src]))
        full[key] = {"ids": ids, "subs": subs}

    js = "  const TYPE_IDS_FULL = " + json.dumps(full, ensure_ascii=False, separators=(",", ":")) + ";\n"
    js += """  CATEGORIES.forEach((c) => {
    if (c.key === 'all') return;
    const conf = TYPE_IDS_FULL[c.key] || { ids: {}, subs: {} };
    Object.keys(conf.ids || {}).forEach((src) => { c.ids[src] = conf.ids[src]; });
    (c.subs || []).forEach((sub) => {
      const sm = (conf.subs || {})[sub.key] || {};
      Object.keys(sm).forEach((src) => { sub.ids[src] = sm[src]; });
    });
  });
"""
    cfg = open(CONFIG_PATH, encoding="utf-8").read()
    # remove old injected block if present
    cfg = re.sub(r"  const TYPE_IDS_FULL = .*?\n  \}\);\n", "", cfg, count=1, flags=re.S)
    marker = "  // 全站不再屏蔽任何分类"
    if marker not in cfg:
        marker = "  const BLOCK_WORDS"
    cfg = cfg.replace(marker, js + "\n" + marker, 1)
    open(CONFIG_PATH, "w", encoding="utf-8").write(cfg)
    print("updated", TYPE_MAP_PATH, "and", CONFIG_PATH)
    for c in cats:
        print(c["key"], {src: len(v) for src, v in full[c["key"]]["ids"].items() if v})


if __name__ == "__main__":
    main()
