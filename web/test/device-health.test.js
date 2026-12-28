import test from 'node:test';
import assert from 'node:assert/strict';
import { deviceHealth } from '../public/assets/device-health.js';
import { previewActions } from '../public/assets/scenario-preview.js';
const now = Date.now(), fresh = { state: 'ready', last_seen: new Date(now).toISOString() };
test('retained ready is not live when panel disconnected or timestamp missing', () => {
  assert.equal(deviceHealth(fresh, 'offline', now).code, 'unknown');
  assert.equal(deviceHealth({ state: 'ready' }, 'online', now).code, 'unknown');
  assert.equal(deviceHealth(fresh, 'online', now).code, 'online');
  assert.equal(deviceHealth(fresh, 'online', now + 31 * 60000).code, 'stale');
  assert.equal(deviceHealth({ state: 'lost' }, 'online', now).code, 'offline');
  assert.equal(deviceHealth({ state: 'alert' }, 'online', now).code, 'unhealthy');
  assert.equal(deviceHealth({ state: 'sleeping' }, 'offline', now).code, 'sleeping');
});
test('preview checks deleted devices, non-settable properties and bounds before save', () => {
  const devices = new Map([['lamp', { name: 'Lamp', meta: { props: { brightness: { type: 'integer', settable: true, min: 0, max: 100 }, sensor: { type: 'float', settable: false } } } }]]);
  assert.equal(previewActions([{ type: 'set', device_id: 'lamp', property: 'brightness', value: 70 }], devices).errors.length, 0);
  for (const action of [
    { type: 'set', device_id: 'removed', property: 'brightness', value: 1 },
    { type: 'set', device_id: 'lamp', property: 'sensor', value: 1 },
    { type: 'set', device_id: 'lamp', property: 'brightness', value: 101 },
    { type: 'delay', seconds: -1 }, { type: 'notify', message: '' },
  ]) assert.ok(previewActions([action], devices).errors.length);
});
