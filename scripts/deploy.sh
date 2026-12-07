#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
files=(-f compose.yaml)
case "${1:-}" in
  "") ;;
  --https) files+=(-f compose.https.yaml) ;;
  *) echo 'Использование: ./scripts/deploy.sh [--https]' >&2; exit 2 ;;
esac
if [[ -f .env ]]; then
  ./scripts/load-image.sh .env
else
  ./scripts/setup-env.sh
fi
docker compose "${files[@]}" up -d --no-build --wait
