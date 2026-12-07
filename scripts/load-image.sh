#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
env_file=${1:-.env}
image=$(docker compose -f compose.yaml --env-file "$env_file" config --images app | grep -E '^doska-app:v[0-9]+\.[0-9]+\.[0-9]+$')
platform=$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}')
case "$platform" in
  linux/amd64|linux/arm64) ;;
  *) echo "Для $platform используйте сборку из исходников (compose.build.yaml)." >&2; exit 1 ;;
esac
image_platform() { docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image"; }
if [[ $(image_platform 2>/dev/null) == "$platform" ]]; then exit 0; fi

archive="doska-linux-${platform#*/}.tar.gz"
url="https://github.com/Comradikov/Doskainterectiv-/releases/download/${image##*:}/$archive"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
echo "Загружаю готовый образ $image ($platform)…"
curl -fLSs --retry 3 "$url.sha256" -o "$archive.sha256"
curl -fL --retry 3 "$url" -o "$archive"
sha256sum --check --strict "$archive.sha256"
docker load < "$archive"
[[ $(image_platform) == "$platform" ]]
