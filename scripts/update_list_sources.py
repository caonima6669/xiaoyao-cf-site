#!/usr/bin/env python3
"""Rebuild the given sources of the list repos and place them into the repo pool.

片库仓池（默认 xiaoyao-list2 ~ xiaoyao-list50，跳过 list7）：
  - 每个仓是独立 Cloudflare Pages 项目（20,000 文件上限）。
  - 95% 阈值（19,000 文件）：某仓更新某源后会超过阈值，就把该源整源迁到池里
    下一个还有余量的仓（老仓里删掉该源、meta 同步移除），不会硬塞爆仓。
  - 前端按各仓 meta.json 自动路由到最新仓里的同名源，无需改代码。

Usage:
  python3 scripts/update_list_sources.py --srcs bf,kc \
      --cache /home/user/list_shard_cache --page-size 200
  （--pool 可显式指定仓目录列表；默认使用本机已存在的 xiaoyao-list2..50）
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(ROOT)
FILE_LIMIT = 20000
ROLL_LIMIT = 19000  # 95%：超过就把源迁到下一仓
CST = timezone(timedelta(hours=8))
DEFAULT_POOL = [f"/home/user/xiaoyao-list{i}" for i in range(2, 51) if i != 7]


def count_files(d):
    if not os.path.isdir(d):
        return 0
    return sum(len(fs) for _r, _d, fs in os.walk(d))


def meta_path(repo):
    return os.path.join(repo, "list", "meta.json")


def ensure_repo(repo):
    os.makedirs(os.path.join(repo, "list"), exist_ok=True)
    if not os.path.exists(meta_path(repo)):
        meta = {
            "v": 1, "updated": "", "pageSize": 200, "total": 0, "pages": 0,
            "sources": {}, "excluded": [],
        }
        with open(meta_path(repo), "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False, separators=(",", ":"))
    hdr = os.path.join(repo, "_headers")
    # 单条规则同时覆盖 meta 与分页：重复规则会让 CF 合并出 "*, *" 非法 ACAO 头，浏览器 CORS 直接拦掉
    hdr_body = "/list/*\n  Cache-Control: public, max-age=300, s-maxage=86400\n  Access-Control-Allow-Origin: *\n"
    cur = ""
    if os.path.exists(hdr):
        cur = open(hdr, encoding="utf-8").read()
    if cur != hdr_body:
        with open(hdr, "w", encoding="utf-8") as f:
            f.write(hdr_body)


def read_meta(repo):
    try:
        with open(meta_path(repo), encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {"v": 1, "pageSize": 200, "total": 0, "pages": 0, "sources": {}, "excluded": []}


def write_meta(repo, meta, updated):
    sources = meta.get("sources") or {}
    total = pages = 0
    for cats in sources.values():
        for cat, v in cats.items():
            pages += int(v.get("pages") or 0)
            if cat != "all":
                total += int(v.get("total") or 0)
    meta["sources"] = sources
    meta["total"] = total
    meta["pages"] = pages
    meta["updated"] = updated
    p = meta_path(repo)
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, p)


def place_source(src, tmp, pool, updated):
    tmeta = read_meta(tmp)
    new_src_meta = (tmeta.get("sources") or {}).get(src)
    if not new_src_meta:
        print(f"!! {src} 构建失败（保留旧数据）", flush=True)
        return False
    new_dir = os.path.join(tmp, "list", src)
    new_count = count_files(new_dir)
    new_subs = (tmeta.get("subs") or {}).get(src) or {}

    owner = -1
    metas = []
    for i, repo in enumerate(pool):
        m = read_meta(repo)
        metas.append(m)
        if src in (m.get("sources") or {}):
            owner = i

    target = -1
    if owner >= 0:
        old_files = count_files(os.path.join(pool[owner], "list", src))
        projected = count_files(pool[owner]) - old_files + new_count
        if projected <= ROLL_LIMIT:
            target = owner
        else:
            # 原仓更新后会超过 95%：整源迁到后面还有余量的仓
            for j in range(owner + 1, len(pool)):
                if count_files(pool[j]) + new_count <= ROLL_LIMIT:
                    target = j
                    break
            if target < 0:
                # 后面满了再从前往后找（跳过原仓）
                for j in range(0, owner):
                    if count_files(pool[j]) + new_count <= ROLL_LIMIT:
                        target = j
                        break
        if target < 0:
            print(f"!! 所有片库仓都已到 95% 阈值（{ROLL_LIMIT}/{FILE_LIMIT}），无法放置 {src}，请再加新仓", flush=True)
            return False
    else:
        for j in range(len(pool)):
            if count_files(pool[j]) + new_count <= ROLL_LIMIT:
                target = j
                break
        if target < 0:
            # 新源：只要没超过硬上限就塞第一个能放下的
            for j in range(len(pool)):
                if count_files(pool[j]) + new_count <= FILE_LIMIT - 10:
                    target = j
                    break
        if target < 0:
            print(f"!! 所有片库仓都放不下 {src}（{new_count} 个文件），请再加新仓", flush=True)
            return False

    # 如果原仓与目标仓不同：从原仓移除该源
    if owner >= 0 and owner != target:
        old_dir = os.path.join(pool[owner], "list", src)
        if os.path.isdir(old_dir):
            shutil.rmtree(old_dir)
        metas[owner].setdefault("sources", {}).pop(src, None)
        if isinstance(metas[owner].get("subs"), dict):
            metas[owner]["subs"].pop(src, None)
        write_meta(pool[owner], metas[owner], updated)
    # 写入目标仓
    dst = os.path.join(pool[target], "list", src)
    if os.path.isdir(dst):
        shutil.rmtree(dst)
    shutil.copytree(new_dir, dst)
    m = metas[target]
    m.setdefault("sources", {})[src] = new_src_meta
    if new_subs:
        m.setdefault("subs", {})[src] = new_subs
    elif isinstance(m.get("subs"), dict):
        m["subs"].pop(src, None)
    m["excluded"] = [x for x in (m.get("excluded") or []) if x != src]
    write_meta(pool[target], m, updated)
    info = new_src_meta.get("all", {})
    moved = f"（从 {os.path.basename(pool[owner])} 迁入）" if (owner >= 0 and owner != target) else ""
    print(
        f"merged {src}: {info.get('total')} 条 / {info.get('pages')} 页 -> "
        f"{os.path.basename(pool[target])} {count_files(pool[target])}/{FILE_LIMIT}{moved}",
        flush=True,
    )
    return True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--srcs", required=True)
    ap.add_argument("--pool", nargs="+", default=None)
    ap.add_argument("--out", default=None)
    ap.add_argument("--cache", default="/home/user/list_shard_cache")
    ap.add_argument("--page-size", type=int, default=200)
    a = ap.parse_args()
    srcs = [s.strip() for s in a.srcs.split(",") if s.strip()]
    if not srcs:
        raise SystemExit("empty --srcs")
    if a.pool:
        pool = a.pool
    elif a.out:
        pool = [a.out]
    else:
        # 只把本机已存在的仓纳入默认池，避免把已部署但未同步到本机的旧仓误当空仓覆盖。
        pool = [p for p in DEFAULT_POOL if os.path.isdir(p)]
        if not pool:
            raise SystemExit("未找到本地片库仓（/home/user/xiaoyao-list2~50，跳过 list7）；请用 --pool 指定至少一个仓")
    for repo in pool:
        ensure_repo(repo)

    updated = datetime.now(CST).isoformat(timespec="seconds")
    ok = True
    for src in srcs:
        tmp = tempfile.mkdtemp(prefix="list_partial_")
        try:
            cmd = [
                sys.executable, os.path.join(ROOT, "build_list_index.py"),
                "--out", tmp, "--cache", a.cache,
                "--only", src, "--page-size", str(a.page_size),
            ]
            try:
                subprocess.run(cmd, check=True)
            except subprocess.CalledProcessError as e:
                print(f"!! {src} 重建失败: {e}", flush=True)
                ok = False
                continue
            if not place_source(src, tmp, pool, updated):
                ok = False
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    print("片库仓占用: " + " | ".join(
        f"{os.path.basename(r)} {count_files(r)}/{FILE_LIMIT}" for r in pool
    ), flush=True)
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
