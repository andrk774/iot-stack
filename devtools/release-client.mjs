// Вызывается только из release-smoke.sh с временным сервером и собственной тестовой БД.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';

const mqtt = createRequire(new URL('../backend/package.json', import.meta.url))('mqtt');
const [mode, lab] = process.argv.slice(2);
const { HTTPS_ADDR, MQTT_ADDR } = process.env;
for (const addr of [HTTPS_ADDR, MQTT_ADDR]) assert.match(addr, /^127\.0\.0\.1:\d+$/);
const origin = 'https://' + HTTPS_ADDR;
let token;
async function api(route, body) {
  const headers = {};
  if (token) headers.authorization = 'Bearer ' + token;
  if (body) headers['content-type'] = Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json';
  const res = await fetch(origin + '/api/' + route, {
    method: body ? 'POST' : 'GET', headers, signal: AbortSignal.timeout(10000),
    body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
  });
  assert.ok(res.ok, route + ' HTTP ' + res.status);
  return res.json();
}

async function waitFor(label, predicate) {
  for (let i = 0; i < 60; i++) {
    if (await predicate()) return;
    await delay(500);
  }
  throw new Error('Timeout: ' + label);
}

async function simulateDevice() {
  const { device, claim_token } = await api('devices', { name: 'Release test' });
  const provision = await api('provision', { claim_token });
  const id = device.id;
  assert.equal(provision.device_id, id);
  const client = await mqtt.connectAsync('mqtts://' + MQTT_ADDR, {
    username: id, clientId: id, password: provision.mqtt.password,
    ca: readFileSync(process.env.NODE_EXTRA_CA_CERTS), reconnectPeriod: 0, connectTimeout: 10000,
  });
  const path = 'devices/' + id;
  const publish = (prop, value) => client.publishAsync('dev/' + id + '/' + prop, JSON.stringify(value), { qos: 1 });
  try {
    await publish('$meta', { name: 'Test', fw: '1.0', props: { temp: { type: 'float' } } });
    await client.publishAsync('dev/' + id + '/$state', 'ready', { qos: 1 });
    await publish('temp', 24.5);
    await verifyTelemetry(id);
    // Синтетический блок только для теста транспорта. Не прошивать на плату.
    const image = Buffer.alloc(4096, 7);
    image[0] = 0xe9;
    const fw = await api('firmwares?name=test&version=1.1', image);
    const { job } = await api(path + '/ota', { firmware_id: fw.id });
    // Подписываемся после публикации, проверяем retained-доставку.
    const received = once(client, 'message', { signal: AbortSignal.timeout(15000) });
    await client.subscribeAsync('dev/' + id + '/+/set', { qos: 1 });
    const [topic, payload, packet] = await received;
    assert.equal(topic, 'dev/' + id + '/$ota/set');
    assert.equal(packet.retain, true);
    const command = JSON.parse(payload);
    assert.equal(command.job, job.id);
    assert.equal(command.size, image.length);
    assert.match(command.path, /^\/api\/ota\/[\w-]+$/);
    await publish('$ota', { job: job.id, status: 'downloading', progress: 40 });
    await waitFor('OTA progress', async () => (await api(path + '/ota')).job.progress === 40);
    const download = await fetch(origin + command.path, { signal: AbortSignal.timeout(10000) });
    assert.equal(download.status, 200);
    const bytes = Buffer.from(await download.arrayBuffer());
    assert.deepEqual(bytes, image);
    assert.equal(createHash('md5').update(bytes).digest('hex'), command.md5);
    await publish('$ota', { job: job.id, status: 'done' });
    await waitFor('OTA done', async () => (await api(path + '/ota')).job.status === 'done');
    assert.equal((await fetch(origin + command.path, { signal: AbortSignal.timeout(10000) })).status, 404);
    console.log('PASS: MQTT over TLS, telemetry, retained OTA, firmware download and device status');
    return id;
  } finally {
    await client.endAsync(true);
  }
}

async function verifyTelemetry(id) {
  await waitFor('telemetry', async () =>
    (await api('devices/' + id + '/telemetry?property=temp')).points.some(p => p.v === 24.5));
}

await waitFor('backend MQTT', async () => (await api('health')).mqtt);
const state = lab + '/state.json';
if (mode === 'create') {
  const login = { email: 'test-' + randomUUID() + '@example.org', password: randomUUID() };
  token = (await api('auth/register', login)).token;
  const id = await simulateDevice();
  writeFileSync(state, JSON.stringify({ login, id }), { mode: 0o600 });
  for (const type of ['zigbee2mqtt', 'esphome', 'tasmota', 'shelly', 'generic']) {
    const config = type === 'generic' ? { mappings: [{ topic: 'room/temp', device_key: 'room', property: 'temp' }] } : {};
    const result = await api('bridges', { type, name: type, config });
    const key = type === 'zigbee2mqtt' ? 'ZIGBEE' : type.toUpperCase();
    appendFileSync(lab + '/.env', key + '_BRIDGE_ID=' + result.bridge.id + '\n' +
      key + '_BRIDGE_TOKEN=' + result.token + '\n' + key + '_MQTT_URL=mqtt://external:1883\n');
  }
} else {
  const { login, id } = JSON.parse(readFileSync(state));
  token = (await api('auth/login', login)).token;
  if (mode === 'bridges') {
    await waitFor('five bridges', async () => {
      const { bridges } = await api('bridges');
      return bridges.length === 5 && bridges.every(b => b.state === 'ready');
    });
    console.log('PASS: five bridges ready');
  } else {
    assert.equal(mode, 'restore');
    assert.equal((await api('devices/' + id)).name, 'Release test');
    assert.equal((await api('devices/' + id + '/ota')).job.status, 'done');
    await verifyTelemetry(id);
    console.log('PASS: login, device, telemetry and OTA history after restore');
  }
}
