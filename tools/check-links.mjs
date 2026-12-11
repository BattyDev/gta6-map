#!/usr/bin/env node
// Weekly check that the pictures the map shows inline, and the basemap tiles, still load.
// Prints a Markdown report; exits 1 when something is broken (the workflow then opens an issue).
// Linked-only pages (Reddit, YouTube and other sites) are not fetched: many block automated checks,
// and the map only links to them.
//   node tools/check-links.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tileRoot } from '../js/leonida-basemap.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const cfg = read('data/map.json'), media = read(cfg.media), gameplay = read(cfg.gameplay);
const embed = cfg.images?.embed || [];
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const inline = u => embed.some(h => host(u) === h || host(u).endsWith('.' + h));

const urls = new Map(); // url -> what uses it
const add = (u, what) => { if (u && inline(u) && !urls.has(u)) urls.set(u, what); };
for (const [k, v] of Object.entries(media.vehicles || {})) add(v.imageUrl, `vehicle ${v.name || k}`);
for (const [k, v] of Object.entries(media.animals || {})) add(v.imageUrl, `animal ${v.name || k}`);
for (const [k, v] of Object.entries(media.weapons || {})) add(v.imageUrl, `weapon ${v.name || k}`);
for (const [k, v] of Object.entries(media.pinPhotos || {})) add(v.imageUrl, `photo ${k}`);
for (const list of Object.values(gameplay.vehicleSpawns || {})) for (const r of list) if (r.type === 'image') add(r.url, 'gameplay view');
// Three tiles over Vice City (zoom 0, 2 and 5) stand in for the basemap. Sea-only tiles are not published.
const tiles = tileRoot.replace(/\/+$/, '');
for (const [z, y, x] of [[0, 0, 0], [2, 7, 7], [5, 60, 58]]) urls.set(`${tiles}/${z}/${z},${y},${x}.jpg`, `basemap tile z${z}`);

async function probe(u) {
  for (const method of ['HEAD', 'GET']) {
    try {
      const r = await fetch(u, { method, redirect: 'follow', signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'leonida-field-map-link-check' } });
      if (r.ok) return null;
      if (method === 'GET') return `HTTP ${r.status}`;
    } catch (e) { if (method === 'GET') return e.name === 'TimeoutError' ? 'timed out' : e.message; }
  }
}

const list = [...urls], broken = [];
for (let i = 0; i < list.length; i += 8) {
  const batch = await Promise.all(list.slice(i, i + 8).map(async ([u, what]) => [u, what, await probe(u)]));
  for (const [u, what, err] of batch) if (err) broken.push(`- ${what}: ${err} ${u}`);
}
console.log(broken.length ? `## ${broken.length} of ${list.length} links are broken\n\n${broken.join('\n')}\n\nCards fall back to a source link, so visitors still reach the picture's page.` : `All ${list.length} checked links load.`);
process.exit(broken.length ? 1 : 0);
