import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canEmbed, slimMedia, photosHtml } from '../js/custom-media.js';
const read = p => JSON.parse(readFileSync(new URL('../data/' + p, import.meta.url), 'utf8'));
const m = read('leonida-customization-media.json'), d = read('leonida-customization.json'), pins = new Set(read('leonida-pins.json').pins.map(p => p.id));

test('every media id exists in the catalog or on the map', () => {
  const items = new Set(d.items.map(i => i.id)), mags = new Set(d.magazines.map(x => x.id));
  for (const id of Object.keys(m.items)) assert.ok(items.has(id), id);
  for (const id of Object.keys(m.magazines)) assert.ok(mags.has(id), id);
  for (const id of Object.keys(m.pins)) assert.ok(pins.has(id), id);
});

test('downloaded files hold no image address unless its source allows embedding and names a policy', () => {
  for (const part of ['styles', 'pins']) {
    const s = read(`customization-media-${part}.json`);
    for (const i of s.images) if (i.imageUrl) assert.ok(canEmbed(i, s.sources[i.source]), i.imageUrl);
  }
  assert.ok(!/"previews"|previewUrl/.test(JSON.stringify(d)), 'the catalog carries no unlicensed preview images');
});

test('the inline rule: allowed, with a policy, an image file, and nothing less', () => {
  const ok = { embed: 'allowed', policyUrl: 'https://x.test/p' }, img = { imageUrl: 'https://x.test/a.webp' };
  assert.ok(canEmbed(img, ok));
  for (const s of [{ ...ok, policyUrl: null }, { ...ok, embed: 'unclear' }, { ...ok, embed: 'not_allowed' }, undefined]) assert.ok(!canEmbed(img, s));
  assert.ok(!canEmbed({ imageUrl: null }, ok)); assert.ok(!canEmbed({ ...img, type: 'video' }, ok));
});

test('an allowed picture renders with its source link beside it; others render the link alone', () => {
  const make = embed => slimMedia({ sources: { a: { name: 'A', credit: 'A', embed, policyUrl: 'https://x.test/p' } }, images: { one: { imageUrl: 'https://x.test/a.webp', sourceUrl: 'https://x.test/page', source: 'a', type: 'image', match: 'variant', note: 'Red <one>', alt: 'Alt' } }, items: { i: ['one'] }, magazines: {}, pins: {} }, 'styles');
  const yes = photosHtml(make('allowed'), [0]), no = photosHtml(make('unclear'), [0]);
  assert.match(yes, /<img src="https:\/\/x\.test\/a\.webp"/);
  assert.doesNotMatch(no, /<img|a\.webp/);
  for (const h of [yes, no]) { assert.match(h, /View original/); assert.match(h, /x\.test\/page/); assert.match(h, /Different version/); assert.match(h, /Red &lt;one&gt;/); }
});

test('photo order follows the media file', () => {
  const s = read('customization-media-styles.json');
  for (const [id, list] of Object.entries(m.items)) assert.deepEqual(s.items[id].map(n => s.images[n].alt), list.map(x => m.images[x].alt));
});
