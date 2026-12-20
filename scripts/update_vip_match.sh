#!/usr/bin/env bash
# 重建并部署跨 VIP 线路轻量匹配索引（xiaoyao-vip-match）
# 任意 VIP 线路更新完静态数据后可运行一次，让详情页的跨线路匹配保持最新。
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${VIP_MATCH_OUT_DIR:-/home/user/xiaoyao-vip-match}"
export VIP_MATCH_OUT_DIR="$OUT_DIR"
python3 "$ROOT/scripts/build_vip_match.py"
if [[ "${1:-}" == "--build-only" ]]; then
  echo "VIP 跨线路匹配索引已构建到 $OUT_DIR（未部署）"
  exit 0
fi
: "${CLOUDFLARE_API_TOKEN:?请先设置 CLOUDFLARE_API_TOKEN}"
export CLOUDFLARE_API_TOKEN
export CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-304744fef9600141d59ce00f5a5e0a95}"
export PATH="$PATH:/home/user/.npm-global/bin"
npx --yes wrangler@3 pages deploy "$OUT_DIR" --project-name=xiaoyao-vip-match --branch=main --commit-dirty=true
