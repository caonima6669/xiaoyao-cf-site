#!/usr/bin/env bash
# Cloudflare Pages Git 构建用：从仓库检出内容里归集运行时白名单到 .deploy-dist
# （与 scripts/rebuild.sh deploy_main 的排除口径一致：不含 data/pages、top-*.json、latest*.json、catalog-*.json）
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
rm -rf .deploy-dist && mkdir -p .deploy-dist
for item in app.html portal.html index.html favicon.ico robots.txt version.txt _headers sw.js assets data; do
  if [ -e "$item" ]; then cp -a "$item" .deploy-dist/; fi
done
rm -rf .deploy-dist/data/pages .deploy-dist/data/ethic
rm -f .deploy-dist/data/top-*.json .deploy-dist/data/latest-*.json .deploy-dist/data/latest18-*.json .deploy-dist/data/catalog-*.json
echo "dist: $(du -sh .deploy-dist | cut -f1), $(find .deploy-dist -type f | wc -l) files"
