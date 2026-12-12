import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexCustomization, whereToGet, applyAfterScan, pinIndex, filterItems, scopeLabel, chapterText, groupKey } from '../js/custom-data.js';

const d = JSON.parse(readFileSync(new URL('../data/leonida-customization.json', import.meta.url), 'utf8'));
const pins = new Set(JSON.parse(readFileSync(new URL('../data/leonida-pins.json', import.meta.url), 'utf8')).pins.map(p => p.id));
const ix = indexCustomization(d);

test('every store location and magazine scan opens an existing map pin', () => {
  for (const s of d.stores) for (const l of s.locations) assert.ok(pins.has(l.mapPinId), l.mapPinId);
  for (const m of d.magazines) assert.ok(pins.has(m.mapPinId), m.mapPinId);
});

test('store to item to pin: an Onyx Salon item lists Onyx Salon and its pin', () => {
  const inv = ix.inventory.get('store:salon-onyx-salon');
  assert.ok(inv.length > 10);
  const where = whereToGet(inv[0].item, ix);
  const onyx = where.find(w => w.store.id === 'store:salon-onyx-salon');
  assert.equal(onyx.locations[0].mapPinId, 'game:barbers-5ab34098');
  assert.equal(onyx.scope, "On this shop's menu");
});

test('Pop Star scans at Abismo Key and applies at salons, kept apart', () => {
  const m = ix.magById.get('magazine:47d8f57b');
  assert.equal(m.mapPinId, 'game:style-magazines-47d8f57b');
  assert.match(m.hint, /Abismo Key/);
  const shops = applyAfterScan(m, ix).flatMap(a => a.shops);
  assert.ok(shops.length >= 2);
  for (const w of shops) { assert.equal(w.store.type, 'hair'); assert.notEqual(w.locations[0]?.mapPinId, m.mapPinId); }
  assert.ok(Number.isFinite(m.unlocks[0].guidePrice), 'guide price kept on the unlock, apart from shop prices');
});

test('The Tower and The High Priestess share one scan pin', () => {
  const m = ix.magById.get('magazine:d36cbdc4');
  assert.deepEqual(m.unlocks.map(u => u.name).sort(), ['The High Priestess Tarot', 'The Tower Tarot']);
  assert.equal(d.magazines.filter(x => x.mapPinId === m.mapPinId).length, 1);
  assert.deepEqual(pinIndex(d)[m.mapPinId].magazine.unlocks.sort(), ['The High Priestess Tarot', 'The Tower Tarot']);
});

test('Zombie Deer keeps its reported prerequisite', () => {
  assert.match(ix.magById.get('magazine:3354c647').prerequisite, /Pet Cemetery/);
});

test('chain listings say branch stock varies; menu and branch listings do not', () => {
  assert.equal(scopeLabel({ scope: 'retailer' }), 'Branch stock varies');
  const it = d.items.find(i => i.offers?.some(o => o.storeId === 'store:247' && o.scope === 'retailer'));
  const w = whereToGet(it, ix).find(x => x.store.id === 'store:247');
  assert.equal(w.scope, 'Branch stock varies');
  assert.ok(w.locations.length > 1);
  assert.notEqual(scopeLabel({ scope: 'menu' }), 'Branch stock varies');
});

test('items without characters show for both Jason and Lucia', () => {
  const either = d.items.filter(i => !i.characters?.length);
  assert.ok(either.length > 0);
  for (const who of ['jason', 'lucia']) { const ids = new Set(filterItems(d.items, { char: who }).map(i => i.id)); assert.ok(either.every(i => ids.has(i.id)), who); }
});

test('chapters: null is unknown, reported and "after" are spelled out', () => {
  assert.equal(chapterText({ chapter: null }), null);
  assert.equal(chapterText(d.items.find(i => i.chapter)), 'Reported: After Chapter 4');
});

test('grouping a design name keeps every shop-specific entry', () => {
  const total = [...ix.groups.values()].reduce((n, g) => n + g.length, 0);
  assert.equal(total, d.items.length);
  assert.ok([...ix.groups.values()].some(g => g.length > 1 && new Set(g.map(groupKey)).size === 1));
});

test('the map pin index matches the data', () => {
  const built = JSON.parse(readFileSync(new URL('../data/customization-pins.json', import.meta.url), 'utf8')).pins;
  assert.deepEqual(built, pinIndex(d));
});
