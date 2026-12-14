#!/usr/bin/env bash
# Изолированная приёмка на локальном Docker. Нужны Node 22+, npm ci в backend и Compose 2.24.4+.
set -euo pipefail
cd "$(dirname "$0")/.."
project="iotcheck$(openssl rand -hex 6)"
lab=$(mktemp -d)
umask 077
# Не наследуем реквизиты реальных интеграций или настройки Compose.
while IFS= read -r key; do unset "$key"; done < <(sed -nE 's/^([A-Z0-9_]+)=.*/\1/p' .env.example)
unset COMPOSE_PROFILES COMPOSE_FILE COMPOSE_PROJECT_NAME
compose() {
  docker compose -p "$project" --env-file "$lab/.env" -f "$lab/docker-compose.yml" -f "$lab/check.yml" "$@"
}
images=()
cleanup() {
  if [ -f "$lab/check.yml" ]; then
    compose --profile '*' down -v --timeout 5 || echo "Проверьте ресурсы проекта $project" >&2
  fi
  for image in "${images[@]}"; do docker image rm "$image" >/dev/null || true; done
  rm -rf -- "$lab"
}
trap cleanup EXIT
sed "s|image: iot/|image: $project/|g" docker-compose.yml > "$lab/docker-compose.yml"
mkdir -p "$lab"/{data/emqx,data/certbot/conf/live/iot,data/certbot/www,data/backups,db,web}
cp -R db/init "$lab/db/"
cp -R emqx nginx "$lab/"
cp -R web/public "$lab/web/"
chmod -R a+rX "$lab"/{db/init,web/public,emqx,nginx}
cert="$lab/data/certbot/conf/live/iot"
openssl req -x509 -nodes -newkey rsa:2048 -days 1 -keyout "$cert/privkey.pem" \
  -out "$cert/fullchain.pem" -subj /CN=localhost -addext subjectAltName=IP:127.0.0.1,DNS:localhost 2>/dev/null
echo "PUBLIC_HOST=127.0.0.1" > "$lab/.env"
for key in POSTGRES_PASSWORD JWT_SECRET MQTT_BACKEND_PASSWORD MQTT_INGEST_PASSWORD MQTT_SCENARIOS_PASSWORD EMQX_COOKIE EMQX_DASHBOARD_PASSWORD EMQX_API_SECRET; do
  value=$(openssl rand -hex 24)
  echo "$key=$value" >> "$lab/.env"
  if [ "$key" = EMQX_API_SECRET ]; then echo "iot-backend:$value" > "$lab/data/emqx/api_keys.conf"; fi
done
chmod 644 "$lab/data/emqx/api_keys.conf"
printf 'listener 1883\nallow_anonymous true\n' > "$lab/mosquitto.conf"
chmod 644 "$lab/mosquitto.conf"
mkdir "$lab/data/certbot/conf/renewal-hooks"
cat > "$lab/check.yml" <<'YAML'
volumes:
  renewal-hooks:
services:
  certbot:
    volumes: !override ["./data/certbot/conf:/etc/letsencrypt", "./data/certbot/www:/var/www/certbot", "renewal-hooks:/etc/letsencrypt/renewal-hooks"]
  emqx:
    ports: !reset []
  nginx:
    ports: !override ["127.0.0.1::443", "127.0.0.1::8883"]
  external:
    image: eclipse-mosquitto:2@sha256:fa12172a051310efe5bcb7a6a11b77bd5faacb82cbacd7742aa758bf024fd8e4
    volumes: ["./mosquitto.conf:/mosquitto/config/mosquitto.conf:ro"]
    networks: [internal]
YAML
# Сборка в исходных контекстах. Временный проект использует только полученные образы.
for service in backend ingest scenarios bridges backup; do
  context=.
  case "$service" in bridges|backup) context=$service ;; esac
  opts=()
  if [ -n "${CODEX_PROXY_CERT:-}" ]; then opts+=(--secret "id=npm_ca,src=$CODEX_PROXY_CERT"); fi
  image="$project/$service:local"
  docker build "${opts[@]}" -t "$image" -f "$service/Dockerfile" "$context"
  images+=("$image")
done
compose up --no-build --wait --wait-timeout 180
export NODE_EXTRA_CA_CERTS="$cert/fullchain.pem"
export HTTPS_ADDR="$(compose port nginx 443)"
export MQTT_ADDR="$(compose port nginx 8883)"
node devtools/release-client.mjs create "$lab"
compose --profile '*' up --no-build --wait --wait-timeout 180
node devtools/release-client.mjs bridges "$lab"
for bridge in zigbee esphome tasmota shelly generic; do
  compose --profile '*' logs "bridge-$bridge" | grep -F 'external mqtt connected: mqtt://external:1883' >/dev/null
done
compose exec -T backup backup.sh now
compose stop backend ingest scenarios
dump=$(compose exec -T backup sh -ec 'cd /backups; ls -t iot-*.dump | head -1')
sql() { compose exec -T postgres psql -U iot -d iot -XAt -v ON_ERROR_STOP=1 -c "$1"; }
# Маркер отличает исходную БД от восстановленной.
sql "UPDATE devices SET name='changed' WHERE name='Release test'"
test "$(sql "SELECT count(*) FROM devices WHERE name='changed'")" = 1
compose exec -T backup bash -ec 'head -c -1024 "/backups/$1" > /tmp/broken.dump; pg_restore --list /tmp/broken.dump >/dev/null' _ "$dump"
if printf 'y\n' | compose exec -T backup restore.sh /tmp/broken.dump; then
  echo "Ошибка: повреждённая копия принята" >&2
  exit 1
fi
test "$(sql "SELECT count(*) FROM devices WHERE name='changed'")" = 1
echo "PASS: damaged backup rejected, original DB unchanged"
printf 'y\n' | compose exec -T backup restore.sh "$dump"
test "$(sql 'SHOW timescaledb.restoring')" = off
test "$(sql "SELECT count(*) FROM devices WHERE name='changed'")" = 0
compose start backend ingest scenarios
compose exec -T nginx nginx -s reload
node devtools/release-client.mjs restore "$lab"
