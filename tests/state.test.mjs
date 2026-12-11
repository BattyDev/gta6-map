import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseState, buildState, searchLocations, MAX_PINS } from '../js/state.js';

test('round-trips a full state', () => {
  const st = { view: { x: 5650, y: 5900, z: -1.5 }, select: 'abc', pins: [{ x: 1, y: 2, title: 'Red car', cat: 'vehicles', note: 'Nights' }], cats: ['vehicles', 'events'], q: 'car', shot: true };
  assert.deepEqual(parseState(buildState(st)), st);
});

test('links stay readable', () => {
  const h = buildState({ view: { x: 10.4, y: 20.6, z: 0 }, pins: [{ x: 1, y: 2, title: 'A b', cat: 'vehicles', note: '' }] });
  assert.equal(h, 'v=10,21,0&pin=1,2|A+b|vehicles');
});

test('pipes in user text cannot break fields', () => {
  const st = parseState(buildState({ pins: [{ x: 1, y: 2, title: 'a|b', cat: 'other', note: 'c|d' }] }));
  assert.equal(st.pins[0].title, 'a/b'); assert.equal(st.pins[0].note, 'c/d');
});

test('tolerates junk and missing parts', () => {
  const st = parseState('#v=abc&pin=1,x|Bad&pin=3,4&shot=yes&cat=');
  assert.equal(st.view, null);
  assert.deepEqual(st.pins, [{ x: 3, y: 4, title: '', cat: 'other', note: '' }]);
  assert.equal(st.shot, true); assert.deepEqual(st.cats, []);
  assert.equal(parseState('?v=1,2').view.z, null);
});

test('caps pins', () => {
  const h = Array.from({ length: 40 }, (_, i) => `pin=${i},${i}`).join('&');
  assert.equal(parseState(h).pins.length, MAX_PINS);
});

test('search ranks title hits first', () => {
  const list = [{ title: 'Diner', note: 'red car parked', category: 'vehicles' }, { title: 'Red car', category: 'vehicles' }];
  assert.deepEqual(searchLocations(list, 'red car').map(l => l.title), ['Red car', 'Diner']);
  assert.equal(searchLocations(list, '').length, 2);
});

test('data files are valid and consistent', () => {
  const read = p => JSON.parse(readFileSync(new URL('../' + p, import.meta.url), 'utf8'));
  const map = read('data/map.json'), cats = read('data/categories.json'), locs = read('data/locations.json');
  const catIds = new Set(cats.map(c => c.id)), ids = new Set();
  assert.ok(catIds.has('other'));
  for (const l of locs) {
    assert.match(l.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, 'kebab-case id: ' + l.id);
    assert.ok(!ids.has(l.id), 'duplicate id ' + l.id); ids.add(l.id);
    assert.ok(catIds.has(l.category), `${l.id}: unknown category ${l.category}`);
    assert.ok(l.x >= 0 && l.x <= map.width && l.y >= 0 && l.y <= map.height, `${l.id}: off the map`);
    assert.ok(l.title, `${l.id}: needs a title`);
  }
});
