#!/usr/bin/env bash
# 手动重建/部署：主站静态数据（catalog/搜索索引/匹配索引/详情桶/片库/分类首屏）一键走完。
#
# 用法：
#   bash scripts/bump.sh 20261220a          # 发新版先改版本号（5 个文件同步）
#   bash scripts/rebuild.sh                 # 只构建不部署（全阶段）
#   bash scripts/rebuild.sh --deploy        # 构建并部署（主站 + detail + list）
#   bash scripts/rebuild.sh --stage match   # 只重建多源匹配索引
#   bash scripts/rebuild.sh --stage topcat --deploy
#   bash scripts/rebuild.sh --stage list --only bf,kc --deploy
#
# 阶段（按依赖顺序）：
#   catalog  合并 bf/kc 分片进 data/catalog（清 jl 遗留，幂等）→ 重建搜索索引 → 重建匹配索引
#   detail   bf/kc 详情桶（build_detail_new_sources.py，全量直建；不再用旧 build_detail_buckets.py）
#   list     片库分页仓 xiaoyao-list2（全量 build_list_index.py --page-size 200；--only 走增量 merge，不删别的源）
#   topcat   分类首屏 + counts.json（split_top_categories.py --counts）
#   all      以上全部
#
# 重要口径：
#   - catalog 不要再用 build_catalog_index.py 整盘重扫：分片里没有伦理补录行，会丢数据。
#   - data/pages/ 不进部署包（--exclude=pages/）；data/top-*.json、latest*.json 前端不读也不上传。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# 片库分页仓：旧仓 /home/user/xiaoyao-list 已冻结（19,136/20,000 文件，快满），
# 后续所有片库更新/重建都写新仓 /home/user/xiaoyao-list2（当前 bf/kc，2,824 页，余量充足）。
LIST_DIR="${LIST_DIR:-/home/user/xiaoyao-list2}"
DETAIL_DIR="${DETAIL_DIR:-/home/user/xiaoyao-detail}"
LIST_CACHE="${LIST_CACHE:-/home/user/list_shard_cache}"
ONLY=""
DEPLOY=0
STAGE="all"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --deploy) DEPLOY=1; shift ;;
    --only)   ONLY="$2"; shift 2 ;;
    --stage)  STAGE="$2"; shift 2 ;;
    catalog|detail|list|topcat|match|all) STAGE="$1"; shift ;;
    *) echo "未知参数: $1" >&2; exit 1 ;;
  esac
done

command -v python3 >/dev/null || { echo "缺 python3" >&2; exit 1; }
command -v wrangler >/dev/null 2>&1 || export PATH="$PATH:/home/user/.npm-global/bin"
command -v wrangler >/dev/null || { echo "缺 wrangler" >&2; exit 1; }
[[ -f "$HOME/.cf_token" ]] || { echo "缺 ~/.cf_token" >&2; exit 1; }

run_catalog() {
  echo "==> [catalog] 合并 bf/kc 分片进 data/catalog（幂等）"
  python3 scripts/merge_catalog_sources.py
  echo "==> [catalog] 重建搜索索引 data/catalog/search"
  python3 scripts/build_catalog_search.py
  echo "==> [match] 重建多源匹配索引 data/match"
  python3 scripts/build_match_index.py
}

run_match() {
  echo "==> [match] 重建多源匹配索引 data/match"
  python3 scripts/build_match_index.py
}

run_detail() {
  local srcs="${ONLY:-bf,kc}"
  echo "==> [detail] 重建详情桶仓 $DETAIL_DIR（srcs=$srcs）"
  python3 scripts/build_detail_new_sources.py --srcs "$srcs" --out "$DETAIL_DIR"
}

# 片库仓容量检查：CF Pages Free 单项目上限 20000 文件
list_quota() {
  local dir="$1" n pct
  n=$(find "$dir" -type f | wc -l | tr -d ' ')
  pct=$(( n * 100 / 20000 ))
  echo "    片库仓文件数: $n / 20000 (${pct}%)，余量 $(( 20000 - n ))"
  if [[ "$n" -ge 19990 ]]; then
    echo "!! 片库仓 $dir 已达上限（$n/20000），停止部署：请新建下一个片库仓，用 update_list_sources.py --out <新仓目录> --srcs <源> 迁走部分源" >&2
    return 1
  fi
  if [[ "$n" -ge 19500 ]]; then
    echo "!! 警告：片库仓已用 ${pct}%（≥19500），快满了！请尽快新建下一个片库仓并迁走源" >&2
  elif [[ "$n" -ge 18000 ]]; then
    echo "! 提示：片库仓已用 ${pct}%（≥18000），接近 20000 上限，下次更新前考虑拆分新仓" >&2
  fi
}

run_list() {
  if [[ -n "$ONLY" ]]; then
    echo "==> [list] 增量更新片库分页仓 $LIST_DIR（only=$ONLY）"
    python3 scripts/update_list_sources.py --srcs "$ONLY" --out "$LIST_DIR" --cache "$LIST_CACHE" --page-size 200
  else
    echo "==> [list] 全量重建片库分页仓 $LIST_DIR（200 条/页，控制在 2 万文件内）"
    python3 scripts/build_list_index.py --out "$LIST_DIR" --cache "$LIST_CACHE" --page-size 200
  fi
  list_quota "$LIST_DIR"
}

run_topcat() {
  echo "==> [topcat] 重建分类首屏 data/topcat + counts.json"
  if ! ls data/top-*.json >/dev/null 2>&1; then
    echo "  !! 主仓缺 data/top-<源>.json，跳过 topcat" >&2
    return 0
  fi
  python3 scripts/split_top_categories.py --counts
}

# ---------- 部署 ----------
# 只上传运行时真正需要的东西：data/pages（分片原片，700MB+）、data/top-*.json（~75MB，构建输入）、
# latest*.json（7.6MB）、catalog-<源>.json 占位文件 前端都不读。
deploy_main() {
  echo "==> 归集并部署主站 xiaoyao"
  rm -rf .deploy-dist && mkdir -p .deploy-dist
  rsync -a --relative \
    --exclude='pages/' \
    --exclude='top-*.json' \
    --exclude='latest-*.json' \
    --exclude='latest18-*.json' \
    --exclude='catalog-*.json' \
    ./app.html ./index.html ./favicon.ico ./robots.txt ./version.txt ./_headers ./sw.js \
    ./assets/ ./data/ \
    .deploy-dist/
  echo "    部署包: $(du -sh .deploy-dist | cut -f1)，$(find .deploy-dist -type f | wc -l) 个文件"
  CLOUDFLARE_API_TOKEN="$(cat "$HOME/.cf_token")" \
    wrangler pages deploy .deploy-dist --project-name=xiaoyao --branch=main --commit-dirty=true
}

deploy_list() {
  echo "==> 部署片库索引仓 xiaoyao-list2"
  list_quota "$LIST_DIR"
  CLOUDFLARE_API_TOKEN="$(cat "$HOME/.cf_token")" \
    wrangler pages deploy "$LIST_DIR" --project-name=xiaoyao-list --branch=main
}

deploy_detail() {
  echo "==> 部署详情桶仓 xiaoyao-detail"
  CLOUDFLARE_API_TOKEN="$(cat "$HOME/.cf_token")" \
    wrangler pages deploy "$DETAIL_DIR" --project-name=xiaoyao-detail --branch=main
}

case "$STAGE" in
  catalog) run_catalog ;;
  match)   run_match ;;
  detail)  run_detail ;;
  list)    run_list ;;
  topcat)  run_topcat ;;
  all)     run_catalog; run_detail; run_list; run_topcat ;;
esac

if [[ "$DEPLOY" -eq 1 ]]; then
  case "$STAGE" in
    catalog|match|topcat|all) deploy_main ;;
  esac
  [[ "$STAGE" == list  || "$STAGE" == all ]] && deploy_list
  [[ "$STAGE" == detail || "$STAGE" == all ]] && deploy_detail
else
  echo "==> 仅构建未部署（加 --deploy 才上线）"
fi