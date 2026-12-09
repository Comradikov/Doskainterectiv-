#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
umask 077
if [[ ! -e .env.library ]]; then
  tmp=$(mktemp .env.library.XXXXXXXX)
  trap 'rm -f -- "$tmp"' EXIT
  while IFS= read -r line; do
    case "$line" in
      LIBRARY_DB_PASSWORD=|LIBRARY_STORE_KEY=|LIBRARY_STORE_SECRET=)
        printf '%s%s\n' "$line" "$(openssl rand -hex 28)" ;;
      *) printf '%s\n' "$line" ;;
    esac
  done < .env.example > "$tmp"
  ln -- "$tmp" .env.library
fi
docker compose --env-file .env.library -f compose.yaml up -d --build --wait
