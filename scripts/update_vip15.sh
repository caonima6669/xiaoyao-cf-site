#!/usr/bin/env bash
# 第十五条 VIP 独立线路（老色p）：抓取 -> 生成静态片库 -> 部署 xiaoyao-vip15 独立项目
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FORCE_FLAG="${VIP_FORCE_REFRESH:-1}"
OUT_DIR="${VIP_OUT_DIR:-/home/user/xiaoyao-vip15}"
CACHE_DIR="${VIP15_CACHE_DIR:-/home/user/xiaoyao-vip15-cache}"
export VIP15_CACHE_DIR="$CACHE_DIR"
if [[ "$FORCE_FLAG" == "1" ]]; then
  python3 "$ROOT/scripts/crawl_vip15.py" --refresh --force
else
  python3 "$ROOT/scripts/crawl_vip15.py" --refresh
fi
VIP_LINE_ID=vip15 VIP_CACHE_DIR="$CACHE_DIR" VIP_OUT_DIR="$OUT_DIR" python3 "$ROOT/scripts/build_vip_data.py"
if [[ "${1:-}" == "--build-only" ]]; then
  echo "VIP15 数据已构建到 $OUT_DIR/vip15（未部署）"
  exit 0
fi
: "${CLOUDFLARE_API_TOKEN:?请先设置 CLOUDFLARE_API_TOKEN}"
export CLOUDFLARE_API_TOKEN
export CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-304744fef9600141d59ce00f5a5e0a95}"
npx --yes wrangler@3 pages deploy "$OUT_DIR" --project-name=xiaoyao-vip15 --branch=main --commit-dirty=true
# 同步刷新跨 VIP 轻量匹配索引（包含 vip15 最新数据）
export PATH="$PATH:/home/user/.npm-global/bin"
bash "$ROOT/scripts/update_vip_match.sh"
