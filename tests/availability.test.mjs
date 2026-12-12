import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPlaces, availabilityById, chapterKey, chapterFilters, chapterShort } from '../js/places.js';
import { parseState, buildState, searchLocations } from '../js/state.js';

const read = p => JSON.parse(readFileSync(new URL('../' + p, import.meta.url), 'utf8'));
const avail = read('data/availability.json'), pinData = read('data/leonida-pins.json');
const places = buildPlaces(pinData, read('data/categories.json'), read('data/locations.json'), read('data/leonida-vehicles.json'), avail);
const byId = new Map(places.map(l => [l.id, l]));

test('every route is complete and points at real pins', () => {
  const seen = new Set();
  for (const r of avail.routes) {
    assert.ok(r.id && r.label && r.trigger?.text && r.condition, `${r.id}: label, trigger and condition`);
    assert.ok(r.chapter === null || Number.isInteger(r.chapter), `${r.id}: chapter is a number or null`);
    assert.ok(avail.evidence[r.evidence], `${r.id}: evidence status`);
    assert.match(r.source, /^https:\/\//, `${r.id}: source URL`);
    for (const k of Object.keys(r.milestones || {})) assert.ok(avail.milestones[k], `${r.id}: milestone ${k}`);
    for (const id of r.pins) {
      assert.ok(pinData.pins.some(p => p.id === id), `${id} is in leonida-pins.json`);
      assert.ok(!seen.has(id), `${id} has one route`); seen.add(id);
    }
  }
  assert.equal(avail.routes.find(r => r.id === 'moses-requests').pins.length, 6);
  const murals = pinData.pins.filter(p => p.category === 'murals').map(p => p.id).sort();
  assert.deepEqual(avail.routes.find(r => r.id === '1010-murals').pins.slice().sort(), murals, 'all five murals');
});

test('a Chapter 2 request: Moses wants the Futo', () => {
  const l = byId.get('game:contact-cars-aebfada1');
  assert.equal(l.title, "Moses Vehicle: '85 Karin Futo");
  assert.equal(chapterKey(l), '2');
  assert.match(l.avail.trigger.text, /Daily Driver/);
  assert.match(l.avail.condition, /request is active/);
  assert.ok(l.avail.milestones.find && l.avail.milestones.drive && !l.avail.milestones.register, 'register not claimed');
  assert.deepEqual([l.x, l.y], [pinData.pins.find(p => p.id === l.id).x, pinData.pins.find(p => p.id === l.id).y], 'coordinates unchanged');
  assert.equal(chapterShort(byId.get('game:standout-vehicles-1515dede')), 'Reported from Ch 2', 'a reported chapter is marked');
});

test('a Chapter 3 mural is a missable trigger with no known cutoff', () => {
  const l = byId.get('game:murals-99a7840a');
  assert.equal(chapterKey(l), '3');
  assert.equal(l.avail.label, 'Chapter 3 · Missable trigger');
  assert.match(l.avail.trigger.text, /1010 Snapmatic post/);
  assert.ok('cutoff' in l.avail && l.avail.cutoff === null);
  assert.match(byId.get('game:garages-930e5970').avail.trigger.text, /all five 1010 murals/);
});

test('conditional and edition routes have no chapter; everything else is Unknown', () => {
  const gator = byId.get('gta6help:unique-swamp-alligator');
  assert.equal(chapterKey(gator), 'cond');
  assert.equal(gator.avail.label, "Requires Bret's clue");
  assert.equal(chapterKey(byId.get('game:mod-shops-8012a216')), 'cond');
  assert.equal(byId.get('game:mod-shops-b7dfc667').avail.label, 'Ultimate Edition');
  const toros = byId.get('game:standout-vehicles-201c05fb');
  assert.equal(toros.avail, undefined); assert.equal(chapterKey(toros), 'unknown');
  assert.deepEqual(chapterFilters(avail).map(f => f.id), ['2', '3', 'cond', 'unknown']);
  assert.equal(availabilityById(null).size, 0);
  assert.ok(searchLocations(places, 'chapter 3').some(l => l.id === 'game:contact-cars-63e8a84f'), 'chapter labels are searchable');
});

test('ch= links: absent shows every chapter, Unknown included', () => {
  assert.equal(parseState('#v=1,2,5').ch, null);
  const st = parseState('#cat=vehicles&ch=2,unknown');
  assert.deepEqual(st.ch, ['2', 'unknown']);
  assert.match(buildState(st), /ch=2,unknown/);
  assert.doesNotMatch(buildState(parseState('#p=game:murals-99a7840a')), /ch=/);
});
