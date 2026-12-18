#!/usr/bin/env python3
"""片库仓容量体检：本地目录文件数 + 线上 list2 的 meta 页数。

用法: python3 scripts/list_quota.py
Cloudflare Pages Free 单项目上限 20000 文件：
  ≥18000 (90%)  提示接近上限
  ≥19500 (97.5%) 强警告：尽快新建下一个片库仓并迁走源
"""
import json
import os
import sys
import time
import urllib.request

LIMIT = 20000
WARN = 18000
CRIT = 19500
LOCAL_DIRS = ["/home/user/xiaoyao-list", "/home/user/xiaoyao-list2"]
ONLINE = [
    ("xiaoyao-list (旧仓,已冻结)", "https://xiaoyao-list.pages.dev/list/meta.json"),
    ("xiaoyao-list2 (新仓)", "https://xiaoyao-list2.pages.dev/list/meta.json"),
]


def level(n):
    if n >= LIMIT:
        return "已超上限，无法部署！"
    if n >= CRIT:
        return f"!! 强警告：快满了（≥{CRIT}），请尽快新建下一个片库仓并迁走源"
    if n >= WARN:
        return f"! 提示：接近上限（≥{WARN}），下次更新前考虑拆分新仓"
    return "正常"


def main():
    rc = 0
    for d in LOCAL_DIRS:
        if not os.path.isdir(d):
            continue
        n = sum(len(fs) for _r, _d, fs in os.walk(d))
        tag = level(n)
        print(f"[本地] {d}: {n} / {LIMIT} ({n * 100.0 / LIMIT:.1f}%) 余量 {LIMIT - n} -> {tag}")
        if n >= CRIT:
            rc = 1
    for label, url in ONLINE:
        try:
            req = urllib.request.Request(url + "?r=" + str(int(time.time())), headers={"User-Agent": "Mozilla/5.0"})
            doc = json.load(urllib.request.urlopen(req, timeout=20))
            n = int(doc.get("pages") or 0) + 2  # 页文件 + meta.json + _headers
            tag = level(n)
            print(f"[线上] {label}: {n} / {LIMIT} ({n * 100.0 / LIMIT:.1f}%) 余量 {LIMIT - n} -> {tag}")
            if n >= CRIT:
                rc = 1
        except Exception as e:  # noqa: BLE001
            print(f"[线上] {label}: 查询失败({e})")
    sys.exit(rc)


if __name__ == "__main__":
    main()
