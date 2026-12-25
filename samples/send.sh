#!/bin/sh
# 模擬ERPの代わりに、company-a のサンプルを送る
set -eu
cd "$(dirname "$0")/company-a"
for type in products transactions; do
  curl -sS -X POST "${API_URL:-http://localhost:3100}/api/ingest/$type" \
    -H 'content-type: application/json' \
    -H "x-api-key: ${ERP_API_KEY:-local-demo-key}" \
    --data-binary "@$type.json"
  echo
done
