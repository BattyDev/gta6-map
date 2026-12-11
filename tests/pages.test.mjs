import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { buildPlaces, staticGroup, assignSlugs, routeOrder, slugify, VERIFY } from '../js/places.js';
import { searchLocations } from '../js/state.js';
import { readForm, reportFromIssue, mergeReport } from '../tools/accept-issue.mjs';

const read = p => JSON.parse(readFileSync(new URL('../' + p, import.meta.url), 'utf8'));
const cats = read('data/categories.json');
const places = buildPlaces(read('data/leonida-pins.json'), cats, read('data/locations.json'), read('data/leonida-vehicles.json'));

test('typo-tolerant search finds cars by name, class and near misses', () => {
  const titles = q => searchLocations(places, q).map(l => l.title);
  assert.equal(titles('toroz')[0], 'Charred Toros');
  assert.ok(titles('alligater').includes('Unique Swamp Alligator'));
  assert.deepEqual(titles('donk').sort(), ['Bourbon Windsor', 'Charred Toros', 'Pink Gin Tulip'], 'vehicle class is searchable, and exact hits suppress near misses like "dock"');
  assert.equal(titles('charred toros')[0], 'Charred Toros', 'exact hits still rank first');
  assert.equal(searchLocations(places, 'zzqx').length, 0, 'short nonsense does not fuzz-match');
});

test('static pages: unique, stable slugs and a page for every lookup entry', () => {
  const set = places.filter(staticGroup);
  assert.ok(set.length > 100);
  const slugs = assignSlugs(set);
  assert.equal(new Set(slugs.values()).size, set.length, 'slugs are unique');
  assert.equal(slugs.get('game:standout-vehicles-201c05fb'), 'charred-toros');
  assert.equal(slugify("One Eyed Willie's"), 'one-eyed-willies');
  const index = read('data/lookup/index.json');
  for (const g of index.groups) {
    for (const p of read(`data/lookup/${g.id}.json`).places) {
      assert.ok(places.some(l => l.id === p.id), `${p.id} is a real place`);
      const slug = p.page.replace(/^.*\/place\/|\/$/g, '');
      assert.ok(existsSync(new URL(`../place/${slug}/index.html`, import.meta.url)), `page for ${p.id}`);
      assert.ok(p.map.endsWith('#p=' + p.id));
    }
  }
  assert.ok(places.find(l => l.id === 'player:mud-crasher-rancher') && staticGroup(places.find(l => l.id === 'player:mud-crasher-rancher')) === 'vehicles', 'player reports get pages');
  assert.ok(VERIFY.player_report);
});

test('route order visits the nearest stop next', () => {
  const stops = [{ id: 'a', x: 0, y: 0 }, { id: 'far', x: 1000, y: 0 }, { id: 'near', x: 10, y: 0 }, { id: 'mid', x: 500, y: 0 }];
  assert.deepEqual(routeOrder(stops).map(s => s.id), ['a', 'near', 'mid', 'far']);
});

const FORM = `### What is it?

Gold Mud Crasher

### Category

Vehicles

### Game coordinates in metres (x east, y north)

-6500, 4290

### Details

Parked behind the  house
at night

### Map link

_No response_

### Screenshots or video

_No response_`;
const ctx = { number: 12, url: 'https://github.com/BattyDev/gta6-map/issues/12', today: '2026-12-11', categories: cats };

test('accepted issues become validated player reports', () => {
  assert.equal(readForm(FORM)['Map link'], '');
  const r = reportFromIssue(FORM, ctx);
  assert.deepEqual([r.id, r.category, r.x, r.y, r.verification, r.note], ['player:gold-mud-crasher-12', 'vehicles', -6500, 4290, 'player_report', 'Parked behind the house at night']);
  assert.match(r.id, /^(player:)?[a-z0-9]+(-[a-z0-9]+)*$/);
  // Coordinates can come from the pasted map link instead.
  const viaLink = FORM.replace('-6500, 4290', '_No response_').replace('### Map link\n\n_No response_', '### Map link\n\nhttps://battydev.com/gta6-map/#v=1,2,5&pin=1946,649|Car|vehicles');
  assert.deepEqual([reportFromIssue(viaLink, ctx).x, reportFromIssue(viaLink, ctx).y], [1946, 649]);
  assert.throws(() => reportFromIssue(FORM.replace('-6500, 4290', '99999,1'), ctx), /coordinates/);
  assert.throws(() => reportFromIssue(FORM.replace('Vehicles', 'Spaceships'), ctx), /category/);
  assert.throws(() => reportFromIssue(FORM.replace('Gold Mud Crasher', '_No response_'), ctx), /What is it/);
  // Markup in the form stays text: it is only ever written as JSON and escaped where shown.
  assert.equal(reportFromIssue(FORM.replace('Gold Mud Crasher', '<img src=x onerror=alert(1)>'), ctx).title, '<img src=x onerror=alert(1)>');
  // Re-labelling the same issue replaces its report instead of adding a second one.
  const once = mergeReport([], r), twice = mergeReport(once, { ...r, title: 'Edited' });
  assert.equal(twice.length, 1); assert.equal(twice[0].title, 'Edited');
  assert.equal(mergeReport(once, { ...r, id: 'player:other-2' }).length, 2);
});
