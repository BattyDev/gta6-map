#!/usr/bin/env node
// End-to-end check that the site works in a real browser: serves this folder, opens the map,
// a place link, a plain place page and a guide, and fails on any page error.
//   node tools/smoke.mjs            (CI runs it after npm test)
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.txt': 'text/plain', '.xml': 'application/xml' };
const server = createServer(async (req, res) => {
  let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
  if (p.includes('..')) { res.writeHead(400).end(); return; }
  let file = join(ROOT, p);
  try { if ((await stat(file)).isDirectory()) file = join(file, 'index.html'); res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }).end(await readFile(file)); }
  catch { res.writeHead(404).end('not found'); }
}).listen(0);
const BASE = `http://localhost:${server.address().port}/`;

const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const open = async url => { await page.goto('about:blank'); await page.goto(BASE + url); await page.waitForSelector('html[data-ready="1"]', { timeout: 60000 }); };

await open('');
check(await page.isVisible('#spoiler-note'), 'map opens spoiler-free with the note');
check((await page.textContent('#list-count')).startsWith('0 places'), 'no places shown before choosing');
await page.click('.chip[data-cat="stunts"]');
await page.click('.sub-chip[data-sub="races"]', { modifiers: ['Shift'] });
check(page.url().endsWith('cat=stunts.races') && await page.locator('.sub-chip').count() === 7, 'stunts split into their parts');
await open('#p=game:standout-vehicles-201c05fb');
await page.waitForSelector('.leaflet-popup h3', { timeout: 15000 }).catch(() => {});
check((await page.textContent('.leaflet-popup h3').catch(() => '')).includes('Charred Toros'), 'a place link opens its card');
check(await page.locator('.leaflet-popup a', { hasText: 'Details page' }).count() === 1, 'the card links its plain page');
check(await page.evaluate(() => window.LeonidaMap.search('toroz').some(l => l.title === 'Charred Toros')), 'search forgives a typo');
const res = await page.goto(BASE + 'place/charred-toros/');
check(res.ok() && (await page.textContent('h1')) === 'Charred Toros' && await page.locator('a.cta').count() === 1, 'plain place page');
await open('guide/?set=vehicles&route=1');
check(await page.locator('article.stop').count() > 50, 'guide lists the vehicles as a route');
check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));

await browser.close(); server.close();
process.exit(failed ? 1 : 0);
