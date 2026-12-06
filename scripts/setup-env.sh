#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
umask 077

if [[ -e .env || -L .env ]]; then
  echo 'Файл .env уже существует. Для запуска используйте текущие настройки.' >&2
  exit 1
fi

read -r -p 'Email преподавателя: ' teacher_email
if [[ ! $teacher_email =~ ^[[:alnum:]_.%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}$ ]]; then
  echo 'Введите email преподавателя в формате teacher@example.org.' >&2
  exit 1
fi
read -r -p 'Домен для HTTPS (оставьте пустым для локального теста): ' domain
if [[ -n $domain && ! $domain =~ ^([[:alnum:]]([[:alnum:]-]*[[:alnum:]])?\.)+[[:alnum:]]([[:alnum:]-]*[[:alnum:]])?$ ]]; then
  echo 'Укажите доменное имя без протокола и пути.' >&2
  exit 1
fi

tmp_env=$(mktemp .env.setup.XXXXXXXX)
trap 'rm -f -- "$tmp_env"' EXIT
postgres_password=$(openssl rand -hex 32)
access_key=$(openssl rand -hex 12)
secret_key=$(openssl rand -hex 32)
while IFS= read -r line; do
  case $line in
    POSTGRES_PASSWORD=*) printf 'POSTGRES_PASSWORD=%s\n' "$postgres_password" ;;
    S3_ACCESS_KEY=*) printf 'S3_ACCESS_KEY=%s\n' "$access_key" ;;
    S3_SECRET_KEY=*) printf 'S3_SECRET_KEY=%s\n' "$secret_key" ;;
    PUBLIC_DOMAIN=*) printf 'PUBLIC_DOMAIN=%s\n' "$domain" ;;
    BOOTSTRAP_TEACHER_EMAIL=*) printf 'BOOTSTRAP_TEACHER_EMAIL=%s\n' "$teacher_email" ;;
    BOOTSTRAP_TEACHER_PASSWORD_HASH=*) ;;
    *) printf '%s\n' "$line" ;;
  esac
done < .env.example > "$tmp_env"
docker compose --env-file "$tmp_env" build app
read -rs -p 'Пароль преподавателя (от 8 символов): ' teacher_password
printf '\n' >&2
read -rs -p 'Повторите пароль: ' confirmation
printf '\n' >&2
if [[ $teacher_password != "$confirmation" ]]; then
  echo 'Пароли различаются.' >&2
  exit 1
fi
hash=$(printf '%s\n' "$teacher_password" | docker compose --env-file "$tmp_env" run --rm -T --no-deps app hash-password)
unset teacher_password confirmation
if [[ ! $hash =~ ^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$ ]]; then
  echo 'Не удалось получить хеш пароля.' >&2
  exit 1
fi
printf "BOOTSTRAP_TEACHER_PASSWORD_HASH='%s'\n" "$hash" >> "$tmp_env"
ln -- "$tmp_env" .env
echo 'Настройки сохранены в .env. Аккаунт преподавателя будет создан при запуске приложения.'
