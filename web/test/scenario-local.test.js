import test from 'node:test';
import assert from 'node:assert/strict';
import { scenarioLocal } from '../public/assets/scenario-local.js';
const storage = () => { const map = new Map(); return {getItem:k=>map.get(k), setItem:(k,v)=>map.set(k,v), removeItem:k=>map.delete(k)}; };
test('scene favorites are scoped, bounded and toggle without duplicates', () => {
  const db=storage(), a=scenarioLocal(db,'alice'), b=scenarioLocal(db,'bob');
  for(const id of ['a','b','c','d']) a.toggle(id);
  assert.throws(()=>a.toggle('e')); assert.deepEqual(b.favorites(),[]);
  a.toggle('b'); assert.deepEqual(a.favorites(),['a','c','d']);
});
test('explicit draft survives reload, is scoped and can be discarded', () => {
  const db=storage(), a=scenarioLocal(db,'alice');
  const draft={name:'Lamp',trigger:{type:'manual'},conditions:[],actions:[{type:'delay',seconds:2}]};
  a.saveDraft('new',draft);
  assert.deepEqual(scenarioLocal(db,'alice').draft('new'),draft);
  assert.equal(scenarioLocal(db,'bob').draft('new'),null);
  a.saveDraft('bad',{actions:[]}); assert.equal(a.draft('bad'),null);
  a.clearDraft('new'); assert.equal(a.draft('new'),null);
});
