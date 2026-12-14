import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setImmediate as tick } from 'node:timers/promises';
import { platformMqtt } from '../src/mqtt-ready.js';

function fixture(enabled = false) {
  const client = Object.assign(new EventEmitter(), {
    connected: true, stream: { destroy() { this.destroyed = true; } },
  });
  const mqtt = platformMqtt(client, enabled, { log() {}, error() {} });
  return { client, mqtt };
}

test('MQTT readiness requires confirmed subscriptions on each connection', async () => {
  const { client, mqtt } = fixture(true);
  let topics;
  client.subscribeAsync = async requested => {
    topics = requested;
    return Object.values(requested);
  };
  client.emit('connect');
  assert.equal(mqtt.connected, false);
  await tick();
  assert.deepEqual(topics, { '$share/backend/dev/+/$ota': { qos: 1 }, '$share/yandex/dev/+/+': { qos: 0 } });
  assert.equal(mqtt.connected, true);
  client.emit('close');
  assert.equal(mqtt.connected, false);
});

test('rejected SUBACK requests a new connection and does not report ready', async () => {
  const { client, mqtt } = fixture();
  client.subscribeAsync = async () => [{ qos: 128 }];
  client.emit('connect');
  await tick();
  assert.equal(client.stream.destroyed, true);
  assert.equal(mqtt.connected, false);
  client.stream = {};
  client.subscribeAsync = async () => [{ qos: 1 }];
  client.emit('connect');
  await tick();
  assert.equal(mqtt.connected, true);
});

test('late subscription failure cannot close a newer connection', async () => {
  const { client, mqtt } = fixture();
  client.subscribeAsync = async () => { throw new Error('disconnected'); };
  client.emit('connect');
  client.stream = { destroy: assert.fail };
  client.subscribeAsync = async () => [{ qos: 1 }];
  client.emit('connect');
  await tick();
  assert.equal(mqtt.connected, true);
});
