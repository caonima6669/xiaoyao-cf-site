#!/usr/bin/env bash
# VIP 独立线路：抓取 -> 生成静态片库 -> 部署 xiaoyao-vip 项目（完全独立于公共线路/片库）
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FORCE_FLAG="${VIP_FORCE_REFRESH:-1}"
OUT_DIR="${VIP_OUT_DIR:-/home/user/xiaoyao-vip}"
if [[ "$FORCE_FLAG" == "1" ]]; then
  python3 "$ROOT/scripts/crawl_vip.py" --refresh --force
else
  python3 "$ROOT/scripts/crawl_vip.py" --refresh
fi
python3 "$ROOT/scripts/build_vip_data.py"
if [[ "${1:-}" == "--build-only" ]]; then
  echo "VIP 数据已构建到 $OUT_DIR（未部署）"
  exit 0
fi
: "${CLOUDFLARE_API_TOKEN:?请先设置 CLOUDFLARE_API_TOKEN}"
export CLOUDFLARE_API_TOKEN
export CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-304744fef9600141d59ce00f5a5e0a95}"
npx --yes wrangler@3 pages deploy "$OUT_DIR" --project-name=xiaoyao-vip --branch=main --commit-dirty=true
