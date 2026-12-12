import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseState, buildState, searchLocations, MAX_PINS } from '../js/state.js';

test('round-trips a full state', () => {
  const st = { view: { x: -6554, y: 4288, z: 5.5 }, select: 'game:standout-vehicles-1515dede', pins: [{ x: 1, y: 2, title: 'Red car', cat: 'vehicles', note: 'Nights' }], cats: ['vehicles', 'events'], ch: ['3', 'unknown'], q: 'car', shot: true };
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
  const map = read('data/map.json'), cats = read('data/categories.json'), locs = read('data/locations.json'), pins = read(map.pins);
  const catIds = new Set(cats.map(c => c.id)), ids = new Set();
  assert.ok(catIds.has('other'));
  // Game metres: the world grid is -16384..16384 on both axes.
  const onMap = (x, y) => Math.abs(x) <= 16384 && Math.abs(y) <= 16384;
  for (const l of locs) {
    assert.match(l.id, /^(player:)?[a-z0-9]+(-[a-z0-9]+)*$/, 'kebab-case id: ' + l.id);
    assert.ok(!ids.has(l.id), 'duplicate id ' + l.id); ids.add(l.id);
    assert.ok(catIds.has(l.category), `${l.id}: unknown category ${l.category}`);
    assert.ok(onMap(l.x, l.y), `${l.id}: off the map`);
    assert.ok(l.title, `${l.id}: needs a title`);
  }
  for (const p of pins.pins) {
    assert.ok(p.id && !ids.has(p.id), 'missing or duplicate pin id ' + p.id); ids.add(p.id);
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && onMap(p.x, p.y), `${p.id}: bad coordinates`);
  }
  // Every export category lands on a legend chip, and no export category is claimed twice by "from".
  const claimed = cats.flatMap(c => c.from || []);
  assert.equal(new Set(claimed).size, claimed.length);
  for (const c of pins.categories) assert.ok(claimed.includes(c.id) || cats.some(k => k.fromGroups?.includes(c.group)), 'unmapped export category ' + c.id);
});

test('spot-check pins keep their game coordinates', () => {
  const pins = JSON.parse(readFileSync(new URL('../data/leonida-pins.json', import.meta.url), 'utf8')).pins;
  const at = id => { const p = pins.find(q => q.id === id); return p && [p.x, p.y]; };
  assert.deepEqual(at('gtadb:L36'), [1946, 649]); // Ocean View Hotel, Vice City
  assert.deepEqual(at('game:standout-vehicles-1515dede'), [-6554, 4288]); // Smuggler Caracara, Port Gellhorn
  assert.deepEqual(at('game:mod-shops-6effa1d1'), [-3088, -6610]); // Coastal Auto Care, Leonida Keys
});

test('stable ids with spaces, commas and colons survive a link', () => {
  const id = 'casual-street:Slinger, Southside';
  assert.equal(parseState(buildState({ select: id })).select, id);
  assert.equal(buildState({ select: 'game:mod-shops-6effa1d1' }), 'p=game:mod-shops-6effa1d1');
});

test('card images resolve through the documented joins', () => {
  const read = p => JSON.parse(readFileSync(new URL('../data/' + p, import.meta.url), 'utf8'));
  const veh = read('leonida-vehicles.json'), media = read('leonida-media.json'), gp = read('leonida-gameplay-media.json');
  const vid = pin => veh.vehiclePins[pin].vehicleId;
  // Named standouts keep their own images, not the stock model's.
  for (const pin of ['game:standout-vehicles-201c05fb', 'game:standout-vehicles-6903f608']) {
    assert.match(media.vehicles[vid(pin)].imageUrl, new RegExp(vid(pin)));
    assert.ok(gp.vehicleSpawns[vid(pin)]?.length, pin + ' has gameplay views');
  }
  assert.ok(!gp.williesLiveries[vid('game:standout-vehicles-201c05fb')] && gp.williesLiveries.toros, 'Charred Toros only has the stock Toros livery');
  for (const pin of ['gta6help:unique-swamp-alligator', 'gta6help:albino-american-alligator']) {
    const aid = media.animalPins[pin];
    assert.ok(media.animals[aid]?.imageUrl && gp.animalSightings[aid]?.length, pin);
  }
  assert.ok(gp.approaches['game:garages-930e5970']?.length, 'Southside Storage approach');
  for (const v of Object.values(veh.vehiclePins)) if (v.vehicleId && veh.vehicles[v.vehicleId]) assert.ok(media.vehicles[v.vehicleId], 'image for ' + v.vehicleId);
});
