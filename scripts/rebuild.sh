#!/usr/bin/env bash
# 手动重建：从分片仓重建 搜索目录 / 片库索引仓 / 详情桶仓 / 分类首屏。
# 平时新片走 Actions 自动增量；本脚本只在需要刷新片库翻页、详情桶、分类计数时手动跑。
#
# 用法：
#   bash scripts/rebuild.sh                 # 全阶段构建，默认只构建不部署
#   bash scripts/rebuild.sh --deploy        # 构建并部署上线
#   bash scripts/rebuild.sh --stage list --only lz,ff --deploy
#   bash scripts/rebuild.sh --stage detail
#   bash scripts/rebuild.sh --stage topcat
#
# 阶段：catalog（主站搜索目录）/ list（片库索引仓 xiaoyao-list）/
#       detail（详情桶仓 xiaoyao-detail，含 jl）/ topcat（分类首屏）/ all（默认）
# 注意：topcat 取主仓 data/top-<源>.json，分片不在本地时计数回退 top 文件，不依赖在线分片仓。

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

LIST_DIR="${LIST_DIR:-/home/user/xiaoyao-list}"
DETAIL_DIR="${DETAIL_DIR:-/home/user/xiaoyao-detail}"
ONLY=""
DEPLOY=0
STAGE="all"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --deploy) DEPLOY=1; shift ;;
    --only)   ONLY="$2"; shift 2 ;;
    --stage)  STAGE="$2"; shift 2 ;;
    catalog|list|detail|topcat|all) STAGE="$1"; shift ;;
    *) echo "未知参数: $1"; exit 1 ;;
  esac
done

# ---------- 前置检查 ----------
command -v python3 >/dev/null || { echo "缺 python3"; exit 1; }
python3 -c "import requests" 2>/dev/null || { echo "缺 requests：pip install requests"; exit 1; }
command -v wrangler >/dev/null || { echo "缺 wrangler"; exit 1; }
[[ -f "$HOME/.cf_token" ]] || { echo "缺 ~/.cf_token"; exit 1; }

only_arg=()
[[ -n "$ONLY" ]] && only_arg=(--only "$ONLY")

# ---------- 构建阶段 ----------
run_catalog() {
  echo "==> [catalog] 重建主站搜索目录 data/catalog"
  python3 scripts/build_catalog_index.py --cache /tmp/nav_index_cache
}

run_list() {
  echo "==> [list] 重建片库索引仓 $LIST_DIR"
  python3 scripts/build_list_index.py --out "$LIST_DIR" --cache /tmp/list_shard_cache "${only_arg[@]}"
}

run_detail() {
  echo "==> [detail] 重建详情桶仓 $DETAIL_DIR"
  python3 scripts/build_detail_buckets.py --out "$DETAIL_DIR" --cache /tmp/detail_shard_cache "${only_arg[@]}"
  echo "==> [detail] 补 jl 详情（直连 juliang 上游批量取）"
  python3 scripts/build_detail_jl.py "$DETAIL_DIR"
}

run_topcat() {
  echo "==> [topcat] 重建分类首屏 data/topcat"
  # 首屏 120 条直接取主仓 top-<源>.json；分片体不在本地时，计数回退 top 文件 counts，
  # 不依赖在线分片仓。只要主仓 data/top-<源>.json 存在即可构建。
  if ! ls data/top-*.json >/dev/null 2>&1; then
    echo "  !! 主仓缺 data/top-<源>.json，跳过 topcat；先跑全量采集 build_<源>.py"
    return 0
  fi
  python3 scripts/split_top_categories.py --counts
}

# ---------- 部署阶段 ----------
deploy_main() {
  echo "==> 归集并部署主站 xiaoyao"
  mkdir -p .deploy-dist
  rsync -a --relative \
    ./app.html ./index.html ./favicon.ico ./robots.txt ./version.txt ./_headers \
    ./assets/ ./data/ \
    .deploy-dist/
  wrangler pages deploy .deploy-dist --project-name=xiaoyao --branch=main --commit-dirty=true
}

deploy_list() {
  echo "==> 部署片库索引仓 xiaoyao-list"
  wrangler pages deploy "$LIST_DIR" --project-name=xiaoyao-list --branch=main
}

deploy_detail() {
  echo "==> 部署详情桶仓 xiaoyao-detail"
  wrangler pages deploy "$DETAIL_DIR" --project-name=xiaoyao-detail --branch=main
}

# ---------- 执行 ----------
case "$STAGE" in
  catalog) run_catalog ;;
  list)    run_list ;;
  detail)  run_detail ;;
  topcat)  run_topcat ;;
  all)     run_catalog; run_list; run_detail; run_topcat ;;
esac

if [[ "$DEPLOY" -eq 1 ]]; then
  case "$STAGE" in
    catalog|topcat|all) deploy_main ;;
  esac
  [[ "$STAGE" == list  || "$STAGE" == all ]] && deploy_list
  [[ "$STAGE" == detail || "$STAGE" == all ]] && deploy_detail
else
  echo "==> 仅构建未部署（加 --deploy 才上线）"
fi
