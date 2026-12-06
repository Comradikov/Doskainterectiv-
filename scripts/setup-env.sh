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
read -r -p 'IPv4 для проверки по HTTP или домен для HTTPS (Enter для localhost): ' address
domain=''
bind_host=127.0.0.1
origin=http://127.0.0.1:8080
if [[ -n $address && $address =~ ^[0-9.]+$ ]]; then
  if [[ ! $address =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ || $address == 0.0.0.0 ]]; then
    echo 'Введите IPv4, по которому участники откроют доску.' >&2
    exit 1
  fi
  IFS=. read -ra octets <<< "$address"
  for octet in "${octets[@]}"; do
    if [[ $octet == 0?* ]] || ((10#$octet > 255)); then
      echo 'Некорректный IPv4.' >&2
      exit 1
    fi
  done
  origin="http://$address:8080"
  if [[ $address == 127.* ]]; then bind_host=$address; else bind_host=0.0.0.0; fi
elif [[ -n $address ]]; then
  if [[ ! $address =~ ^([[:alnum:]]([[:alnum:]-]*[[:alnum:]])?\.)+[[:alnum:]]([[:alnum:]-]*[[:alnum:]])?$ ]]; then
    echo 'Укажите доменное имя без протокола и пути.' >&2
    exit 1
  fi
  domain=$address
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
    BIND_HOST=*) printf 'BIND_HOST=%s\n' "$bind_host" ;;
    APP_ORIGIN=*) printf 'APP_ORIGIN=%s\n' "$origin" ;;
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
