#!/usr/bin/env bash
# Восстановление базы из бэкапа. Сначала остановите сервисы, которые пишут в базу:
#   docker compose stop backend ingest scenarios
#   docker compose exec backup restore.sh iot-2026-10-23T0330.dump      # файл из ./data/backups
#   docker compose exec backup restore.sh s3://bucket/iot-backups/iot-2026-10-23T0330.dump
#   docker compose start backend ingest scenarios
set -euo pipefail

src="${1:-}"
[ -n "$src" ] || { echo "usage: restore.sh <файл в /backups | s3://...>" >&2; exit 2; }

file="$src"
download=""
temporary=""
cleanup() {
  if [ -n "$temporary" ]; then
    dropdb --if-exists "$temporary" || echo "Проверьте временную базу $temporary" >&2
  fi
  if [ -n "$download" ]; then rm -f "$download"; fi
}
trap cleanup EXIT
if [[ "$src" == s3://* ]]; then
  file="$(mktemp)"
  download="$file"
  args=()
  [ -n "${S3_ENDPOINT:-}" ] && args+=(--endpoint-url "$S3_ENDPOINT")
  aws "${args[@]}" s3 cp --only-show-errors "$src" "$file"
elif [[ "$src" != /* ]]; then
  file="${BACKUP_DIR:-/backups}/$src"
fi
[ -f "$file" ] || { echo "нет файла $file" >&2; exit 1; }
pg_restore --list "$file" >/dev/null

: "${PGDATABASE:?set PGDATABASE}"
case "$PGDATABASE" in postgres|template0|template1) echo "Нужна база приложения" >&2; exit 2;; esac

active="$(psql -XAtc "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()
  AND pid <> pg_backend_pid() AND backend_type = 'client backend'")"
if [ "$active" != "0" ]; then
  echo "К базе подключено клиентов: $active. Остановите: docker compose stop backend ingest scenarios" >&2
  exit 1
fi

suffix="$(date -u +%Y%m%d_%H%M%S)_$$"
stage="iot_restore_$suffix"
previous="iot_previous_$suffix"
read -r -p "Заменить $PGDATABASE из $(basename "$file"), сохранив текущую базу как $previous? [y/N] " ok
[ "$ok" = y ] || { echo "отменено"; exit 1; }

# pg_restore --clean на рабочей БД может оставить её частично перезаписанной.
# Загружаем последовательно в чистую БД с установленным TimescaleDB.
createdb -T template0 "$stage"
temporary="$stage"
echo "Временная база: $stage"
sql() { psql -X -v ON_ERROR_STOP=1 -d "$stage" -c "$1"; }
sql 'CREATE EXTENSION IF NOT EXISTS timescaledb'
sql 'SELECT timescaledb_pre_restore()'
pg_restore --exit-on-error --no-owner --dbname="$stage" "$file"
sql 'SELECT id FROM users LIMIT 0; SELECT id FROM devices LIMIT 0; SELECT time FROM telemetry LIMIT 0;'

# В одной транзакции. Если остались клиенты, PostgreSQL отменит обе операции.
psql -X -v ON_ERROR_STOP=1 -d postgres -v current="$PGDATABASE" -v previous="$previous" -v stage="$stage" <<'SQL'
BEGIN;
ALTER DATABASE :"current" RENAME TO :"previous";
ALTER DATABASE :"previous" ALLOW_CONNECTIONS false;
ALTER DATABASE :"stage" RENAME TO :"current";
COMMIT;
SQL
temporary=""
echo "Предыдущая база: $previous (подключения выключены)"
psql -X -v ON_ERROR_STOP=1 -c 'SELECT timescaledb_post_restore()'
echo "Готово. Запустите: docker compose start backend ingest scenarios"
