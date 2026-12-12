import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
const root = new URL('../', import.meta.url), read = p => readFileSync(new URL(p, root), 'utf8');
const data = JSON.parse(read('data/guides.json')), pins = new Set(JSON.parse(read('data/leonida-pins.json')).pins.map(p => p.id));

test('every guide step has a source, and every local link and map pin exists', () => {
  for (const g of data.guides) {
    for (const s of g.steps) assert.ok(s.src?.length && s.src.every(k => data.sources[k]), `${g.id}: ${s.title}`);
    const html = read(`guides/${g.id}/index.html`);
    for (const [, id] of html.matchAll(/href="\.\.\/\.\.\/#p=([^"]+)"/g)) assert.ok(pins.has(id), id);
    for (const [, path] of html.matchAll(/href="\.\.\/\.\.\/((?:browse|guides|customize)\/[^"?]*)/g)) assert.ok(existsSync(new URL(path + 'index.html', root)), `${g.id}: ${path}`);
  }
});

test('checklists hold the expected places', () => {
  const n = id => [...read(`guides/${id}/index.html`).matchAll(/type="checkbox"/g)].length;
  assert.deepEqual(['1010-cheetah', 'andrew-node-thrax', 'moses-cars', 'kenton-treasures', 'luxury-watches', 'magazine-styles'].map(n), [5, 15, 7, 7, 12, 45]);
});

test('the Thrax needs 10 of the 15 tags, in the guide and on its map card', () => {
  assert.match(read('guides/andrew-node-thrax/index.html'), /data-need="10"/);
  const r = JSON.parse(read('data/availability.json')).routes.find(x => x.id === 'andrew-node-thrax');
  assert.match(r.trigger.text, /any 10 of the 15/);
});
