#!/usr/bin/env bash
# 第十三条 VIP 独立线路（黄色仓库）：抓取 -> 生成静态片库 -> 部署 xiaoyao-vip13 独立项目
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FORCE_FLAG="${VIP_FORCE_REFRESH:-1}"
OUT_DIR="${VIP_OUT_DIR:-/home/user/xiaoyao-vip13}"
CACHE_DIR="${VIP13_CACHE_DIR:-/home/user/xiaoyao-vip13-cache}"
export VIP13_CACHE_DIR="$CACHE_DIR"
if [[ "$FORCE_FLAG" == "1" ]]; then
  python3 "$ROOT/scripts/crawl_vip13.py" --refresh --force
else
  python3 "$ROOT/scripts/crawl_vip13.py" --refresh
fi
VIP_LINE_ID=vip13 VIP_CACHE_DIR="$CACHE_DIR" VIP_OUT_DIR="$OUT_DIR" python3 "$ROOT/scripts/build_vip_data.py"
if [[ "${1:-}" == "--build-only" ]]; then
  echo "VIP13 数据已构建到 $OUT_DIR/vip13（未部署）"
  exit 0
fi
: "${CLOUDFLARE_API_TOKEN:?请先设置 CLOUDFLARE_API_TOKEN}"
export CLOUDFLARE_API_TOKEN
export CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-304744fef9600141d59ce00f5a5e0a95}"
npx --yes wrangler@3 pages deploy "$OUT_DIR" --project-name=xiaoyao-vip13 --branch=main --commit-dirty=true
# 同步刷新跨 VIP 轻量匹配索引（包含 vip13 最新数据）
export PATH="$PATH:/home/user/.npm-global/bin"
bash "$ROOT/scripts/update_vip_match.sh"
