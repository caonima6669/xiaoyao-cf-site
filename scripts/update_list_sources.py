#!/usr/bin/env python3
"""Rebuild only the given sources of the list repo (now xiaoyao-list2) and merge
them in, leaving the other sources' pages untouched.

build_list_index.py deletes every p*.json under <out>/list before writing, so
it cannot be pointed at the real repo with --only. This wrapper builds into a
temp dir, copies the rebuilt source dirs over, and recounts meta.json.

Usage:
  python3 scripts/update_list_sources.py --srcs bf,kc \
      --out /home/user/xiaoyao-list2 --cache /home/user/list_shard_cache --page-size 200
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(ROOT)

FILE_LIMIT = 20000   # Cloudflare Pages Free 单项目文件上限
WARN_FILES = 18000   # 90% 提示
CRIT_FILES = 19500   # 97.5% 强警告


def quota_report(out_dir):
    n = sum(len(fs) for _r, _d, fs in os.walk(out_dir))
    pct = n * 100.0 / FILE_LIMIT
    print(f"[list-quota] {out_dir}: {n} / {FILE_LIMIT} 文件 ({pct:.1f}%)，余量 {FILE_LIMIT - n}", flush=True)
    if n >= CRIT_FILES:
        print(f"!! 警告：{out_dir} 片库仓已用 {pct:.1f}%（≥{CRIT_FILES}），快满了！请尽快新建下一个片库仓并迁走源", flush=True)
    elif n >= WARN_FILES:
        print(f"! 提示：{out_dir} 片库仓已用 {pct:.1f}%（≥{WARN_FILES}），接近 20000 上限，下次更新前考虑拆分新仓", flush=True)
    return n


def recount(sources):
    total = pages = 0
    for cats in sources.values():
        for cat, v in cats.items():
            pages += int(v.get("pages") or 0)
            if cat != "all":
                total += int(v.get("total") or 0)
    return total, pages


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--srcs", required=True)
    ap.add_argument("--out", default="/home/user/xiaoyao-list2")
    ap.add_argument("--cache", default="/home/user/list_shard_cache")
    ap.add_argument("--page-size", type=int, default=200)
    a = ap.parse_args()
    srcs = [s.strip() for s in a.srcs.split(",") if s.strip()]
    if not srcs:
        raise SystemExit("empty --srcs")

    tmp = tempfile.mkdtemp(prefix="list_partial_")
    try:
        cmd = [
            sys.executable, os.path.join(ROOT, "build_list_index.py"),
            "--out", tmp, "--cache", a.cache,
            "--only", ",".join(srcs), "--page-size", str(a.page_size),
        ]
        subprocess.run(cmd, check=True)
        new_meta = json.load(open(os.path.join(tmp, "list", "meta.json"), encoding="utf-8"))
        new_sources = new_meta.get("sources") or {}
        failed = [s for s in srcs if s not in new_sources]
        if failed:
            print("!! 这些源本次构建失败（保留旧数据）:", failed, flush=True)

        real_list = os.path.join(a.out, "list")
        for s in new_sources:
            dst = os.path.join(real_list, s)
            if os.path.isdir(dst):
                shutil.rmtree(dst)
            shutil.copytree(os.path.join(tmp, "list", s), dst)
            print(f"merged {s}: {new_sources[s].get('all', {}).get('total')} 条 / {new_sources[s].get('all', {}).get('pages')} 页", flush=True)

        meta_path = os.path.join(real_list, "meta.json")
        old = json.load(open(meta_path, encoding="utf-8"))
        merged = dict(old)
        merged["sources"] = dict(old.get("sources") or {})
        merged["sources"].update(new_sources)
        total, pages = recount(merged["sources"])
        merged["total"] = total
        merged["pages"] = pages
        exc = [x for x in (old.get("excluded") or []) if x not in srcs and x != "jl"]
        exc += [x for x in (new_meta.get("excluded") or []) if x not in exc]
        merged["excluded"] = exc
        merged["updated"] = new_meta.get("updated") or old.get("updated")
        merged["pageSize"] = new_meta.get("pageSize") or old.get("pageSize")
        tmp_meta = meta_path + ".tmp"
        with open(tmp_meta, "w", encoding="utf-8") as f:
            json.dump(merged, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(tmp_meta, meta_path)
        print(f"meta: total={total} pages={pages} sources={list(merged['sources'].keys())}", flush=True)
        quota_report(a.out)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()