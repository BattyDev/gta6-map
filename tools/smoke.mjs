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
check((await page.getAttribute('.catalog img', 'src')).startsWith('https://leonidapedia.wiki/') && await page.locator('.catalog a').count() === 1, 'a car page shows its car, with credit');
await open('guide/?set=vehicles&route=1');
check(await page.locator('article.stop').count() > 50, 'guide lists the vehicles as a route');
// Customization on a phone: store -> item -> pin, magazine scan vs apply, Back, direct links.
const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
phone.on('pageerror', e => errors.push(String(e)));
const popen = async url => { await phone.goto('about:blank'); await phone.goto(BASE + url); await phone.waitForSelector('html[data-ready="1"]', { timeout: 60000 }); };
await popen('customize/?view=stores&shop=store:salon-onyx-salon');
check((await phone.textContent('#sheet-title')).trim() === 'Onyx Salon', 'customize: a direct store link opens the store');
await phone.click('#sheet details summary'); await phone.locator('#sheet .inv a').first().tap();
check(phone.url().includes('item=appearance'), 'customize: store opens an item');
await phone.goBack();
check(phone.url().includes('shop=store:salon-onyx-salon') && (await phone.textContent('#sheet-title')).trim() === 'Onyx Salon', 'customize: Back returns to the store');
await phone.goForward(); await phone.locator('#sheet .maplink').first().tap();
await phone.waitForSelector('html[data-ready="1"]'); await phone.waitForSelector('.leaflet-popup .cust', { timeout: 15000 }).catch(() => {});
check(/#.*p=game:barbers-/.test(phone.url()) && await phone.locator('.leaflet-popup .cust').count() > 0, 'customize: an item location opens its pin, with the shop inventory');
await popen('customize/?view=magazines&mag=magazine:47d8f57b');
check((await phone.getAttribute('#sheet a.cta', 'href')).endsWith('#p=game:style-magazines-47d8f57b') && await phone.locator('#sheet .step:nth-of-type(3) .offer').count() >= 2, 'customize: Pop Star scans at its pin and applies at salons');
await popen('customize/?item=' + encodeURIComponent('clothing:body-armor'));
check(await phone.locator('#sheet .scope', { hasText: 'Branch stock varies' }).count() > 0, 'customize: chain listings say branch stock varies');
await popen('#p=game:tattoo-magazines-d36cbdc4'); await phone.waitForSelector('.leaflet-popup .cust.mag', { timeout: 15000 }).catch(() => {});
check(/Tower.*Priestess|Priestess.*Tower/.test(await phone.textContent('.leaflet-popup .cust.mag').catch(() => '')), 'customize: the tarot pin shows both unlocks');
const gp = JSON.parse(await readFile(join(ROOT, 'data/leonida-gameplay-media.json'), 'utf8'));
await phone.goto(BASE + 'browse/'); await phone.click('a[href="willies-paint-jobs/"]'); await phone.waitForURL(/willies-paint-jobs\/$/);
check(await phone.locator('.willies > li').count() === Object.keys(gp.williesLiveries).length && await phone.locator('.willies a[href*="reddit.com"]').count() >= 3, "browse: Willie's paint jobs lists every car with an example");
const br = await phone.goto(BASE + 'browse/stunts/races/');
check(br.ok() && await phone.locator('ul.browse li').count() > 5, 'browse: a category page lists its places');

// Guides: the legend links to them, ticks survive a reload, and a row opens its pin.
await popen(''); await phone.evaluate(() => { const p = document.querySelector('#panel'); if (p.classList.contains('is-hidden')) document.querySelector('#toggle-legend, [data-toggle-legend]')?.click(); });
check(await phone.locator('.sections a[href="guides/"]').count() === 1, 'the legend links to the guides');
await phone.goto(BASE + 'guides/andrew-node-thrax/'); await phone.locator('.checks label').first().tap(); await phone.reload();
check((await phone.textContent('.tally')) === '1 found, 10 needed, 15 in all', 'guides: a tick is saved');
await phone.locator('.checks .go a').first().tap(); await phone.waitForSelector('.leaflet-popup h3', { timeout: 60000 }).catch(() => {});
check((await phone.textContent('.leaflet-popup h3').catch(() => '')).includes('No Flusher'), 'guides: a checklist row opens its pin');

// The tour stops at Styles, Lists and Guides, each with a working link.
await popen('#demo'); const toured = [];
for (let i = 0; i < 12 && await phone.isVisible('#demo'); i++) {
  if (await phone.isVisible('[data-demo=open]')) toured.push(await phone.getAttribute('[data-demo=open]', 'href') + (await phone.locator('.sections .is-lit').isVisible() ? '+lit' : ''));
  const n = await phone.textContent('.demo-count'); await phone.tap('[data-demo=next]');
  await phone.waitForFunction(t => document.querySelector('#demo').hidden || document.querySelector('.demo-count').textContent !== t, n, { timeout: 15000 });
}
check(toured.join(' ') === 'customize/ browse/+lit guides/+lit', 'the tour visits Styles, Lists and Guides');
check(!await phone.isVisible('#panel'), 'the tour puts the phone legend away again');

// Photos: sources that don't allow embedding get a credited link, and their sites are never contacted.
const media = JSON.parse(await readFile(join(ROOT, 'data/leonida-customization-media.json'), 'utf8'));
const site = u => new URL(u).hostname.split('.').slice(-2).join('.');
const barred = new Set(Object.values(media.images).filter(i => { const m = media.sources[i.source]; return m.embed !== 'allowed' || !m.policyUrl; }).flatMap(i => [i.imageUrl, i.sourceUrl].filter(Boolean).map(site)));
const asked = []; phone.on('request', r => { if (/^https?:/.test(r.url()) && barred.has(site(r.url()))) asked.push(r.url()); });
const cust = async q => { await popen('customize/?' + q); await phone.waitForSelector('html[data-photos="ready"]', { timeout: 20000 }); };
await cust('item=' + encodeURIComponent('appearance:hair-onyx-salon-long-wavy-and-loose-bun-lucia'));
check(await phone.locator('#sheet .photo-link').count() >= 1 && await phone.locator('#sheet .entry').count() >= 3 && await phone.locator('#sheet .maplink').count() >= 3, 'photos: a design sold at several shops keeps its shops and map links');
await cust('view=magazines&mag=magazine:d36cbdc4');
check(await phone.locator('#sheet .step:nth-of-type(1) .photo').count() === 1 && await phone.locator('#sheet .step:nth-of-type(2) .photo').count() === 2, 'photos: the tarot magazine shows one pickup and both looks');
await cust('item=' + encodeURIComponent(media.unmatched.find(u => u.id.startsWith('appearance:')).id));
check((await phone.textContent('#sheet')).includes('No verified photo yet') && await phone.locator('#sheet .sw').count() >= 1, 'photos: an unmatched item says so and keeps its icon');
await cust('view=items&char=lucia&type=hair'); await phone.evaluate(() => scrollTo(0, document.body.scrollHeight));
check(await phone.locator('.has-photo').count() > 20, 'photos: the list marks items that have one');
await popen('#p=game:cards-jack-of-hearts-1edca357'); await phone.waitForSelector('.leaflet-popup .photo', { timeout: 20000 }).catch(() => {});
check(/Different version[\s\S]*Red version[\s\S]*Deep Red/.test(await phone.textContent('.leaflet-popup').catch(() => '')), 'photos: a card in another color is labelled with its note');
check(await phone.locator('.photo img').count() === 0 && asked.length === 0, 'photos: nothing is requested from sites that do not allow embedding' + (asked.length ? ': ' + asked[0] : ''));

check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));

await browser.close(); server.close();
process.exit(failed ? 1 : 0);
