#!/usr/bin/env node
// Screenshot a map view for a person or an AI agent.
//
// Coordinates are GTA VI game metres (x east, y north); zoom runs 0 (whole state) to 7.
//   node tools/screenshot.mjs --at 1946,649 --zoom 5 --pin "1946,649|Cool car|vehicles|Night only" -o car.png
//   node tools/screenshot.mjs --select "game:standout-vehicles-1515dede" -o caracara.png
//   node tools/screenshot.mjs --url "https://battydev.com/gta6-map/#v=-3088,-6610,3" -o keys.png
//   node tools/screenshot.mjs --base http://localhost:8080/ --cat vehicles,events -o all.png
//
// Screenshot mode (no panels, caption bar) is on unless --ui is passed.
// Prints the PNG path and the share link for the same view.
import { chromium } from 'playwright';
import { buildState, parseState } from '../js/state.js';

const args = process.argv.slice(2);
const opt = { base: 'https://battydev.com/gta6-map/', out: 'map.png', width: 1280, height: 800, pins: [], ui: false };
for (let i = 0; i < args.length; i++) {
  const a = args[i], next = () => args[++i];
  if (a === '--base') opt.base = next();
  else if (a === '--url') opt.url = next();
  else if (a === '--at') opt.at = next();
  else if (a === '--zoom' || a === '-z') opt.zoom = Number(next());
  else if (a === '--select' || a === '-p') opt.select = next();
  else if (a === '--pin') opt.pins.push(next());
  else if (a === '--cat') opt.cat = next();
  else if (a === '--size') [opt.width, opt.height] = next().split('x').map(Number);
  else if (a === '-o' || a === '--out') opt.out = next();
  else if (a === '--ui') opt.ui = true;
  else if (a === '--channel') opt.channel = next(); // chrome | msedge
  else if (a === '-h' || a === '--help') { console.log('See the header of tools/screenshot.mjs or /llms.txt'); process.exit(0); }
  else { console.error('Unknown option ' + a); process.exit(2); }
}

let url;
if (opt.url) {
  const u = new URL(opt.url);
  const st = parseState(u.hash || u.search);
  st.shot = !opt.ui;
  url = u.origin + u.pathname + '#' + buildState(st);
} else {
  const st = parseState(opt.pins.map(p => 'pin=' + encodeURIComponent(p)).join('&'));
  if (opt.at) { const [x, y] = opt.at.split(',').map(Number); st.view = { x, y, z: opt.zoom ?? 5 }; }
  else if (opt.zoom !== undefined && st.pins.length) st.view = { x: st.pins[0].x, y: st.pins[0].y, z: opt.zoom };
  if (opt.select) st.select = opt.select;
  if (opt.cat) st.cats = opt.cat.split(',');
  st.shot = !opt.ui;
  url = opt.base.replace(/#.*$/, '') + '#' + buildState(st);
}

// Playwright's own Chromium if installed, else whichever Chrome or Edge the machine has.
async function launch() {
  for (const channel of [opt.channel, undefined, 'chrome', 'msedge'].filter((c, i) => i || c)) {
    try { return await chromium.launch(channel ? { channel } : {}); } catch (e) { if (channel === 'msedge') throw e; }
  }
}
const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: opt.width, height: opt.height }, deviceScaleFactor: 2 });
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('html[data-ready="1"]', { timeout: 30000 });
  await page.evaluate(() => window.LeonidaMap.idle());
  await page.screenshot({ path: opt.out });
  const share = await page.evaluate(() => { window.LeonidaMap.setShot(false); return window.LeonidaMap.shareUrl(); });
  console.log(JSON.stringify({ png: opt.out, url, share: share.replace(/^https?:\/\/[^#]+/, opt.base.replace(/#.*$/, '')) }, null, 2));
} finally { await browser.close(); }
