#!/usr/bin/env node
// Builds the plain pages that people, search engines and chatbots can read without running the map:
//   place/<slug>/index.html   one page per car-related place (facts, sources, map picture, map link)
//   place/index.html          every one of them, grouped
//   data/lookup/<group>.json  small lookup files (id, name, area, coordinates, links); index.json lists them
//   browse/<category>/<sub>/  every place of one kind, as a plain list with map links (all 10,000+ places)
//   guides/<id>/              how-to guides with checklists, from data/guides.json (see tools/guides.mjs)
//   data/customization-media-{styles,pins}.json  photo links for customize/ and the map, without image
//                             addresses that may not be shown inline (js/custom-media.js)
//   data/customization-pins.json  which map pins are stores (items by type) or magazine scans, for the map's cards
//   sitemap.xml               for search engines
// The map's spoiler-free start is untouched: these pages are only reached by looking for one place.
//
//   node tools/build-pages.mjs                 write the files
//   node tools/build-pages.mjs --check         exit 1 if any written file is out of date (CI)
//   node tools/build-pages.mjs --images        also capture place/<slug>/map.jpg from a running map
//        [--base http://localhost:8080/] [--force]   (npm run serve first; --force re-captures existing ones)
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPlaces, staticGroup, STATIC_GROUPS, assignSlugs, VERIFY, distance, fmtDistance, chapterShort } from '../js/places.js';
import { pinIndex, indexCustomization } from '../js/custom-data.js';
import { guidePages } from './guides.mjs';
import { slimMedia } from '../js/custom-media.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://battydev.com/gta6-map/';
const args = process.argv.slice(2);
const CHECK = args.includes('--check'), IMAGES = args.includes('--images'), FORCE = args.includes('--force');
const BASE = args.includes('--base') ? args[args.indexOf('--base') + 1] : 'http://localhost:8080/';

const read = p => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const cfg = read('data/map.json'), cats = read('data/categories.json'), curated = read('data/locations.json');
const pinData = read(cfg.pins), veh = read(cfg.vehicles), media = read(cfg.media), gameplay = read(cfg.gameplay), availability = read(cfg.availability);
const all = buildPlaces(pinData, cats, curated, veh, availability);
const custom = read(cfg.customization), customPins = pinIndex(custom), cix = indexCustomization(custom);
const places = all.filter(staticGroup).sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
const slugs = assignSlugs(places);

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safe = u => /^https?:\/\//i.test(String(u || '')) ? u : '';
const a = (u, text) => safe(u) ? `<a href="${esc(u)}" rel="noopener">${esc(text)}</a>` : '';
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const money = n => '$' + Math.round(n).toLocaleString('en-US');
const mapLink = id => `${SITE}#p=${id}`;
const pageUrl = id => `${SITE}place/${slugs.get(id)}/`;
const RATINGS = [['speed', 'Speed'], ['acceleration', 'Acceleration'], ['asphaltHandling', 'Handling'], ['offRoadHandling', 'Off-road'], ['strength', 'Strength']];
const vName = id => veh.vehicles?.[id]?.name || id;
const hasImage = l => existsSync(join(ROOT, 'place', slugs.get(l.id), 'map.jpg'));

// What a bot or a person needs about one place, as plain data (also the lookup-file entry).
function facts(l) {
  const vp = veh.vehiclePins?.[l.id], v = vp?.vehicleId && veh.vehicles?.[vp.vehicleId];
  const ver = VERIFY[l.verification];
  return {
    id: l.id, name: l.title, kind: l.subName, area: l.zone || l.region, x: Math.round(l.x), y: Math.round(l.y),
    position: ver ? ver[0] : null, lastChecked: l.lastChecked || null,
    map: mapLink(l.id), page: pageUrl(l.id), image: hasImage(l) ? pageUrl(l.id) + 'map.jpg' : null,
    vehicle: v ? { name: v.name, class: v.class || null, ratingsFor: vp.statScope === 'standout_preset' ? 'this car' : 'base model', ratings: v.ratings ? Object.fromEntries(Object.entries(v.ratings).map(([k, n]) => [k, Math.round(n * 10) / 10])) : null } : undefined,
    // null: no documented route yet (Unknown). Otherwise the chapter and what the route still needs.
    availability: l.avail ? { chapter: l.avail.chapter ?? null, label: l.avail.label, trigger: l.avail.trigger?.text || null, condition: l.avail.condition || null,
      ...(l.avail.milestones ? { milestones: l.avail.milestones } : {}), ...('cutoff' in l.avail ? { cutoff: l.avail.cutoff } : {}),
      evidence: l.avail.evidence, source: l.avail.source, checked: l.avail.checked ?? null } : null,
    source: l.source || null,
  };
}

function availHtml(l) {
  const r = l.avail;
  if (!r) return '<dt>Available from</dt><dd>Unknown: no documented route yet.</dd>';
  const ev = availability.evidence?.[r.evidence] || [r.evidence, ''];
  const steps = Object.entries(availability.milestones || {}).filter(([k]) => r.milestones?.[k]).map(([k, n]) => `<dt>${esc(n)}</dt><dd>${esc(r.milestones[k])}</dd>`).join('');
  return `<dt>Available from</dt><dd><b>${esc(r.label)}</b>: ${esc(r.trigger?.text || '')}${r.condition ? `. ${esc(r.condition)}` : ''}<br><small>${esc(ev[0])}: ${esc(ev[1])} ${a(r.source, host(r.source) || 'source')}${r.checked ? `, checked ${esc(r.checked)}` : ''}</small></dd>${steps}`;
}

// The catalog picture of this page's car or animal, loaded from its own site. Same rule as the map:
// only hosts in data/map.json images.embed are shown inline. If it fails to load, the credited link stays.
const embeddable = u => (cfg.images?.embed || []).some(h => host(u) === h || host(u).endsWith('.' + h));
function catalogPicture(l) {
  const vp = veh.vehiclePins?.[l.id], v = vp?.vehicleId && veh.vehicles?.[vp.vehicleId];
  const own = media.vehicles?.[vp?.vehicleId], animal = media.animals?.[media.animalPins?.[l.id]];
  const img = own || (v?.baseVehicleId && media.vehicles?.[v.baseVehicleId]) || animal;
  if (!img || !safe(img.imageUrl) || !embeddable(img.imageUrl)) return '';
  const label = img === animal ? img.name : own && vp.statScope !== 'base_model_reference' ? img.name : `${img.name} (base model, for reference; this one can look different)`;
  return `<figure class="catalog"><img src="${esc(img.imageUrl)}" alt="${esc(label)}" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()"><figcaption>${esc(label)}. Picture: ${a(img.sourceUrl, 'LeonidaPedia')}. Game imagery &copy; Rockstar Games.</figcaption></figure>`;
}

function vehicleHtml(l) {
  const vp = veh.vehiclePins?.[l.id]; if (!vp) return '';
  const v = vp.vehicleId && veh.vehicles?.[vp.vehicleId], out = ['<section><h2>The car</h2>'];
  if (v) {
    const base = v.baseVehicleId && veh.vehicles[v.baseVehicleId];
    out.push(`<p><b>${esc(v.name)}</b>${v.class ? `, ${esc(v.class)}` : ''}${base ? `, built on the ${esc(base.name)}` : ''}.</p>`);
    if (v.ratings) {
      out.push(`<table class="ratings"><caption>${vp.statScope === 'standout_preset' ? 'Menu ratings for this exact car' : `Menu ratings for the base ${esc(base?.name || v.name)}, for reference`} (out of ${veh.ratingsScale || 10})</caption>`);
      for (const [k, n] of RATINGS) if (Number.isFinite(v.ratings[k])) out.push(`<tr><th>${n}</th><td><meter min="0" max="${veh.ratingsScale || 10}" value="${v.ratings[k].toFixed(1)}"></meter></td><td>${v.ratings[k].toFixed(1)}</td></tr>`);
      out.push(`</table><p class="credit">Ratings: ${a(veh.sources?.vehicleMenu, 'LeonidaPedia')} vehicle-menu data${veh.sources?.vehicleMenuBuild ? `, game build ${esc(veh.sources.vehicleMenuBuild)}` : ''}.</p>`);
    }
  }
  if (vp.appearance) out.push(`<p>Look for: ${esc(vp.appearance)}.</p>`);
  if (vp.locationDetail) out.push(`<p>Found at ${esc(vp.locationDetail)}.</p>`);
  if (vp.unlock) out.push(`<p>Unlock: ${esc(vp.unlock)}</p>`);
  if (Number.isFinite(vp.registrationPrice)) out.push(`<p>Registration: ${money(vp.registrationPrice)}</p>`);
  const cat = media.vehicles?.[vp.vehicleId] || (v?.baseVehicleId && media.vehicles?.[v.baseVehicleId]);
  const refs = gameplay.vehicleSpawns?.[vp.vehicleId] || [];
  const links = [
    cat && `${a(cat.sourceUrl, 'Menu card on LeonidaPedia')}${media.vehicles?.[vp.vehicleId] ? '' : ' (base model)'}`,
    ...refs.map(r => `${a(r.type === 'video' ? r.url : r.sourceUrl || r.url, r.type === 'video' ? 'Video clip' : r.type === 'image' ? 'Gameplay screenshot' : 'Guide page')}${r.credit ? ` by ${esc(r.credit)}` : ''}`),
    vp.mediaUrl && a(vp.mediaUrl, 'Photos'), vp.sourceUrl && `${a(vp.sourceUrl, 'Source')} (${esc(host(vp.sourceUrl))})`,
  ].filter(Boolean);
  if (links.length) out.push(`<h3>Pictures and sources</h3><ul>${links.map(x => `<li>${x}</li>`).join('')}</ul><p class="credit">Game imagery is &copy; Rockstar Games. It is linked or loaded from the sites that published it, not copied here.</p>`);
  const shop = vp.dedicatedShopPinId && all.find(p => p.id === vp.dedicatedShopPinId);
  if (shop && slugs.has(shop.id)) out.push(`<p>Its mod shop: <a href="../${slugs.get(shop.id)}/">${esc(shop.title)}</a></p>`);
  const liv = gameplay.williesLiveries?.[vp.vehicleId] || (v?.baseVehicleId && gameplay.williesLiveries?.[v.baseVehicleId]);
  if (liv?.length) out.push(`<p>Willie's Mystery Paint Job example${gameplay.williesLiveries?.[vp.vehicleId] ? '' : ` on a stock ${esc(vName(v.baseVehicleId))} (this exact car may not be eligible)`}: ${liv.map(r => a(r.sourceUrl || r.url, r.credit || 'example')).filter(Boolean).join(', ')}</p>`);
  out.push('</section>');
  return out.join('');
}

function shopHtml(l) {
  const s = veh.shops?.[l.id]; if (!s) return '';
  const out = [`<section><h2>The shop</h2><p><b>${esc(s.specialty || 'Mod shop')}</b>${s.edition === 'ultimate' ? ' (Ultimate Edition)' : ''}${s.offerHighlights?.length ? `: ${s.offerHighlights.map(esc).join(', ')}` : ''}.</p>`];
  const obs = (veh.upgradeObservations || []).filter(o => o.shopPinId === l.id);
  if (obs.length) {
    out.push('<table class="upgrades"><caption>Upgrades players have seen here</caption><tr><th>Upgrade</th><th>On</th><th>Price</th><th>Effect</th><th>Sources</th></tr>');
    for (const o of obs) {
      const delta = Object.entries(o.ratingDelta || {}).map(([k, d]) => `${d > 0 ? '+' : ''}${d} ${(RATINGS.find(r => r[0] === k)?.[1] || k).toLowerCase()}`).join(', ');
      const price = Number.isFinite(o.observedPrice) ? money(o.observedPrice) + (o.listedPrice && o.listedPrice !== o.observedPrice ? ` (listed ${money(o.listedPrice)})` : '') : '';
      out.push(`<tr><td>${esc(o.name)}${o.menu ? `<br><small>${esc(o.menu)}</small>` : ''}</td><td>${esc(vName(o.vehicleId))}</td><td>${price}</td><td>${esc(delta)}</td><td>${[a(o.videoUrl, 'Video'), a(o.sourceUrl, 'Source')].filter(Boolean).join(' ')}</td></tr>`);
    }
    out.push('</table>');
  }
  const w = veh.williesCreations;
  if (w?.shopPinId === l.id) out.push(`<p><b>${esc(w.name)}</b>${w.menu ? ` in ${esc(w.menu)}` : ''}${Number.isFinite(w.listedPrice) ? `, ${money(w.listedPrice)} before discounts` : ''}, Ultimate Edition.${w.revealedAfterPurchase ? ' The paint is revealed after you buy it.' : ''} ${[a(w.showcaseUrl, 'Showcase'), a(veh.sources?.williesGuide, "Willie's guide")].filter(Boolean).join(' ')}</p>`);
  if (safe(s.partsFinderUrl)) out.push(`<p>${a(s.partsFinderUrl, 'Parts finder')} (external, by GTA 6 Cars)</p>`);
  out.push(`<p class="credit">Shop details: ${a(veh.sources?.shopGuide, 'Guías GTA 6')} and ${a(veh.sources?.menus, 'NiaMeowDB')}.</p></section>`);
  return out.join('');
}

function animalHtml(l) {
  const aid = media.animalPins?.[l.id], an = aid && media.animals?.[aid]; if (!an) return '';
  const refs = gameplay.animalSightings?.[aid] || [];
  const seen = new Set();
  const links = [a(an.sourceUrl, 'Wildlife card on LeonidaPedia'), ...refs.map(r => { const u = r.type === 'video' ? r.url : r.sourceUrl || r.url; if (seen.has(u)) return ''; seen.add(u); return `${a(u, r.type === 'video' ? 'Sighting video' : 'Sighting screenshots')}${r.credit ? ` by ${esc(r.credit)}` : ''}`; })].filter(Boolean);
  return `<section><h2>Where to look</h2><p>This is a search area: the animal can spawn anywhere around here, not only at the pin.</p><ul>${links.map(x => `<li>${x}</li>`).join('')}</ul><p class="credit">Game imagery is &copy; Rockstar Games. It is linked or loaded from the sites that published it, not copied here.</p></section>`;
}

const STYLE = '<link rel="stylesheet" href="../../css/place.css">';
const FOOT = `<footer><p>Fan-made. Not affiliated with or endorsed by Rockstar Games or Take-Two Interactive.</p>
<p>Map tiles: GTA VI Map Tiles, YANIS v18, &copy; GTADB.ORG and contributors, <a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener">CC BY 4.0</a>. Map data: <a href="https://gta6help.com/map/data/" rel="noopener">GTA6Help</a> (CC BY 4.0), GTAVIMap and GTADB. Vehicle data: LeonidaPedia. Full list: Sources &amp; Credits on the <a href="../../">map</a>.</p></footer>`;

function placePage(l) {
  const f = facts(l), ver = VERIFY[l.verification], group = STATIC_GROUPS[staticGroup(l)];
  const near = places.filter(p => p.id !== l.id).map(p => [p, distance(l, p)]).sort((x, y) => x[1] - y[1]).slice(0, 4);
  const desc = `Where to find ${l.title} in GTA VI: ${l.subName || group.name} in ${f.area || 'Leonida'}. Game coordinates x ${f.x}, y ${f.y}, with a map link.`;
  const ld = { '@context': 'https://schema.org', '@type': 'Place', name: `${l.title} (GTA VI)`, description: desc, url: f.page, hasMap: f.map, ...(f.image ? { image: f.image } : {}) };
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(l.title)}: GTA VI location | Leonida Field Map</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(f.page)}">
<meta property="og:title" content="${esc(l.title)}: GTA VI location">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(f.page)}">${f.image ? `\n<meta property="og:image" content="${esc(f.image)}">\n<meta property="og:image:width" content="960">\n<meta property="og:image:height" content="600">\n<meta name="twitter:card" content="summary_large_image">` : ''}
<link rel="alternate" type="application/json" href="../../data/lookup/${staticGroup(l)}.json" title="${esc(group.name)} as JSON">
${STYLE}
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>
</head>
<body>
<nav class="crumbs"><a href="../../">Leonida Field Map</a> / <a href="../">Places</a> / ${esc(group.name)}</nav>
<main>
<h1>${esc(l.title)}</h1>
<p class="kind">${esc(l.subName || group.name)}${f.area ? ` in ${esc(f.area)}` : ''}</p>
<p><a class="cta" href="${esc(f.map)}">Open on the map</a></p>
${catalogPicture(l)}${f.image ? `<figure><img src="map.jpg" width="960" height="600" alt="Map of ${esc(f.area || 'Leonida')} with ${esc(l.title)} marked"><figcaption>Map tiles: GTADB.ORG and contributors, YANIS v18, CC BY 4.0.</figcaption></figure>` : ''}
<dl class="facts">
<dt>Where</dt><dd>${esc(l.region || f.area || 'Leonida')}</dd>
<dt>Game coordinates</dt><dd>x ${f.x}, y ${f.y} <small>(metres; x grows east, y grows north)</small></dd>
${availHtml(l)}
<dt>Position</dt><dd>${ver ? `${esc(ver[0])}: ${esc(ver[2])}` : 'Curated'}</dd>${l.lastChecked ? `\n<dt>Last checked</dt><dd>${esc(l.lastChecked)}</dd>` : ''}${l.source ? `\n<dt>Source</dt><dd>${a(l.source, host(l.source) || 'source')}</dd>` : ''}
<dt>Map link</dt><dd><a href="${esc(f.map)}">${esc(f.map)}</a></dd>
</dl>
${l.note ? `<p>${esc(l.note)}</p>` : ''}${vehicleHtml(l)}${shopHtml(l)}${animalHtml(l)}
<section><h2>Nearby</h2><ul>${near.map(([p, d]) => `<li><a href="../${slugs.get(p.id)}/">${esc(p.title)}</a> <small>${esc(p.subName || '')}, ${fmtDistance(d)} away</small></li>`).join('')}</ul></section>
<p class="wrong"><a href="https://github.com/BattyDev/gta6-map/issues/new?template=correction.yml&amp;title=${encodeURIComponent('[Fix] ' + l.title)}&amp;place=${encodeURIComponent(l.id)}" rel="noopener">Wrong spot or detail? Tell us</a></p>
</main>
${FOOT}
</body>
</html>
`;
}

function indexPage() {
  const groups = Object.entries(STATIC_GROUPS).map(([gid, g]) => {
    const list = places.filter(l => staticGroup(l) === gid);
    return list.length ? `<section><h2>${esc(g.name)} <small>${list.length}</small></h2><p class="credit">As JSON: <a href="../data/lookup/${gid}.json">data/lookup/${gid}.json</a></p><ul class="index">${list.map(l => `<li><a href="${slugs.get(l.id)}/">${esc(l.title)}</a> <small>${esc(l.zone || '')}</small></li>`).join('')}</ul></section>` : '';
  }).join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>GTA VI car locations, mod shops and rare wildlife | Leonida Field Map</title>
<meta name="description" content="Every standout car, contact car, mod shop, Pay 'n' Spray, car meet and rare animal on the Leonida Field Map, each with game coordinates, sources and a map link.">
<link rel="canonical" href="${SITE}place/">
<meta property="og:title" content="GTA VI car locations | BattyDev's Interactive Map of Leonida">
<meta property="og:url" content="${SITE}place/">
<meta property="og:image" content="${SITE}assets/social.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="../css/place.css">
</head>
<body>
<nav class="crumbs"><a href="../">Leonida Field Map</a> / Places</nav>
<main>
<h1>Places</h1>
<p>${places.length} car-related places, each with its own page, game coordinates, sources and a link that opens it on the map. Build a printable guide or a route from any of them on the <a href="../guide/">guide page</a>.</p>
${groups}
</main>
${FOOT.replace(/\.\.\/\.\.\//g, '../')}
</body>
</html>
`;
}

// ---------- browse pages: every place of one kind, as a plain list ----------
// browse/ lists the legend categories, browse/<cat>/ its kinds, browse/<cat>/<sub>/ the places with map links.
const subName = Object.fromEntries(pinData.categories.map(c => [c.id, c.name]));
const subOf = l => l.sub || (l.verification === 'player_report' ? 'player-reports' : 'curated');
const browse = new Map(); // cat -> sub -> [place]
for (const l of all) { const c = cats.some(k => k.id === l.category) ? l.category : 'other'; const s = subOf(l); if (!browse.has(c)) browse.set(c, new Map()); const m = browse.get(c); if (!m.has(s)) m.set(s, []); m.get(s).push(l); }
const nameOfSub = s => subName[s] || (s === 'player-reports' ? 'Player reports' : 'Curated places');
const shell = (depth, title, desc, crumbs, body) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | Leonida Field Map</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${SITE}${'browse/' + crumbs.map(c => c[0]).filter(Boolean).join('/') + (crumbs.length ? '/' : '')}">
<meta property="og:title" content="${esc(title)} | BattyDev's Interactive Map of Leonida">
<meta property="og:image" content="${SITE}assets/social.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="${'../'.repeat(depth)}css/place.css">
</head>
<body>
<nav class="crumbs"><a href="${'../'.repeat(depth)}">Leonida Field Map</a> / ${depth > 1 ? `<a href="${'../'.repeat(depth - 1)}">Browse</a>` : 'Browse'}${crumbs.map(([, t, href]) => ` / ${href ? `<a href="${href}">${esc(t)}</a>` : esc(t)}`).join('')}</nav>
<main>
${body}
</main>
${FOOT.replace(/\.\.\/\.\.\//g, '../'.repeat(depth))}
</body>
</html>
`;
const catShowAll = (c, s) => { const cat = cats.find(k => k.id === c); return `${SITE}#cat=${cat?.split && s ? `${c}.${s}` : c}`; };
function browseRow(l, depth) {
  const up = '../'.repeat(depth);
  const store = customPins[l.id]?.stores, mag = customPins[l.id]?.magazine;
  const extra = [
    slugs.has(l.id) ? `<a href="${up}place/${slugs.get(l.id)}/">details</a>` : '',
    store ? store.map(s => `<a href="${up}customize/?view=stores&amp;shop=${encodeURIComponent(s.id)}">${esc(s.name)} items</a>`).join(' ') : '',
    mag ? `<a href="${up}customize/?view=magazines&amp;mag=${encodeURIComponent(mag.id)}">${esc(mag.unlocks.join(' & '))}</a>` : '',
  ].filter(Boolean).join(' · ');
  const ch = chapterShort(l);
  return `<li><a href="${SITE}#p=${esc(l.id)}">${esc(l.title)}</a> <small>${esc(l.zone || l.region || '')}${ch ? ' · ' + esc(ch) : ''}${extra ? ' · ' : ''}</small>${extra ? `<small>${extra}</small>` : ''}</li>`;
}
const browseOut = new Map();
// browse/willies-paint-jobs/: every car with a Mystery Paint Job example (gameplay.williesLiveries), grown by the data.
const WILLIES = 'willies-paint-jobs', willieCars = Object.entries(gameplay.williesLiveries || {}).filter(([, r]) => r.length).sort((x, y) => vName(x[0]).localeCompare(vName(y[0])));
const cars = n => `${n} ${n === 1 ? 'vehicle' : 'vehicles'}`;
function williesPage() {
  const w = veh.williesCreations || {}, shop = all.find(l => l.id === w.shopPinId);
  const proof = { community_screenshot: 'Player screenshot', community_screenshot_vehicle_identified_in_comments: 'Player screenshot; the vehicle was identified in the comments', community_report_additional_cosmetics: 'Player report' };
  const example = r => `${a(r.sourceUrl || r.url, r.type === 'video' ? 'Watch the paint job' : r.type === 'image' ? 'See the paint job' : 'Read the report')} <small>${esc([proof[r.evidence], r.credit && 'by ' + r.credit].filter(Boolean).join(', '))}</small>`;
  const row = ([id, refs]) => {
    const m = media.vehicles?.[id];
    const pic = m && embeddable(m.imageUrl) ? `<figure class="catalog"><img src="${esc(m.imageUrl)}" alt="${esc(vName(id))} before the paint job" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()"><figcaption>Before the paint job. Picture: ${a(m.sourceUrl, 'LeonidaPedia')}. Game imagery &copy; Rockstar Games.</figcaption></figure>` : '';
    return `<li><h2>${esc(vName(id))}</h2>${pic}${refs.map(r => `<p>${example(r)}</p>`).join('')}</li>`;
  };
  const more = (gameplay.williesGallery || []).map(r => `<li>${a(r.sourceUrl || r.url, /youtu/.test(host(r.url)) ? 'Video showcase' : 'Player thread')}${r.credit ? ` <small>by ${esc(r.credit)}</small>` : ''}</li>`).join('');
  return shell(2, "Willie's Mystery Paint Jobs in GTA VI", `Examples of the Mystery Paint Job from One Eyed Willie's in GTA VI, on ${cars(willieCars.length)} so far, with credited sources.`, [[WILLIES, "Willie's Mystery Paint Jobs"]],
    `<h1>Willie's Mystery Paint Jobs</h1><p class="kind">${cars(willieCars.length)} with an example so far</p>
<p>${shop ? `${esc(shop.title)} sells` : 'Sold as'} the ${esc(w.name || 'Mystery Paint Job')}${w.menu ? ` under ${esc(w.menu)}` : ''}${Number.isFinite(w.listedPrice) ? ` for ${money(w.listedPrice)} before discounts` : ''} (Ultimate Edition).${w.revealedAfterPurchase ? ' You only see the paint after you buy it.' : ''}</p>
<p>These are the vehicles we have an example for, not every one that can get the paint job.</p>
${shop ? `<p><a class="cta" href="${SITE}#p=${esc(shop.id)}">Show the shop on the map</a>${slugs.has(shop.id) ? ` <a href="../../place/${slugs.get(shop.id)}/">Shop details</a>` : ''}</p>` : ''}
<ul class="browse willies">${willieCars.map(row).join('\n')}</ul>
${more ? `<h2>More examples</h2><ul>${more}</ul>` : ''}`);
}
if (willieCars.length) browseOut.set(`browse/${WILLIES}/index.html`, williesPage());
browseOut.set('browse/index.html', shell(1, 'Browse every place on the map', 'Every kind of place on the Leonida Field Map, from cars and stunts to stores and collectibles, as plain lists with map links.', [],
  `<h1>Browse</h1><p>Every place on the map by kind, as plain lists. Each place opens on the map; each kind has a "Show all on the map" link.</p>
<p><a class="cta" href="../customize/">Customization: clothes, hair, tattoos and magazine styles</a> <a class="cta" href="../guides/">Guides</a></p>
${cats.filter(c => browse.has(c.id)).map(c => { const subs = [...browse.get(c.id)]; const n = subs.reduce((t, [, l]) => t + l.length, 0);
    return `<section><h2><a href="${c.id}/">${esc(c.name)}</a> <small>${n.toLocaleString('en-US')}</small></h2>${c.id === 'vehicles' && willieCars.length ? `<p><a href="${WILLIES}/">Willie's Mystery Paint Jobs</a> <small>${cars(willieCars.length)} with an example</small></p>` : ''}<ul class="index">${subs.sort((a, b) => nameOfSub(a[0]).localeCompare(nameOfSub(b[0]))).map(([s, l]) => `<li><a href="${c.id}/${s}/">${esc(nameOfSub(s))}</a> <small>${l.length}</small></li>`).join('')}</ul></section>`; }).join('\n')}`));
for (const [c, subs] of browse) {
  const cat = cats.find(k => k.id === c) || { id: c, name: c };
  browseOut.set(`browse/${c}/index.html`, shell(2, `${cat.name} in GTA VI`, `Every kind of ${cat.name.toLowerCase()} on the Leonida Field Map, with map links.`, [[c, cat.name]],
    `<h1>${esc(cat.name)}</h1><p><a class="cta" href="${catShowAll(c)}">Show all on the map</a></p>${c === 'vehicles' && willieCars.length ? `<p><a href="../${WILLIES}/">Willie's Mystery Paint Jobs</a> <small>${cars(willieCars.length)} with an example</small></p>` : ''}<ul class="index">${[...subs].sort((a, b) => nameOfSub(a[0]).localeCompare(nameOfSub(b[0]))).map(([s, l]) => `<li><a href="${s}/">${esc(nameOfSub(s))}</a> <small>${l.length}</small></li>`).join('')}</ul>`));
  for (const [s, list] of subs) {
    const sorted = list.slice().sort((a, b) => (a.zone || '').localeCompare(b.zone || '') || a.title.localeCompare(b.title));
    browseOut.set(`browse/${c}/${s}/index.html`, shell(3, `${nameOfSub(s)} in GTA VI`, `All ${list.length} ${nameOfSub(s).toLowerCase()} on the Leonida Field Map, each with a link that opens it on the map.`, [[c, cat.name, '../'], [s, nameOfSub(s)]],
      `<h1>${esc(nameOfSub(s))}</h1><p class="kind">${esc(cat.name)} · ${list.length} place${list.length === 1 ? '' : 's'}</p><p><a class="cta" href="${catShowAll(c, s)}">Show all on the map</a></p>
<ul class="browse">${sorted.map(l => browseRow(l, 3)).join('\n')}</ul>`));
  }
}

// ---------- write (or check) ----------
const guideOut = guidePages({ data: read('data/guides.json'), pins: pinData.pins, categories: pinData.categories, magazines: custom.magazines, esc, SITE, foot: d => FOOT.replaceAll('../../', '../'.repeat(d)) });
const outputs = new Map([...browseOut, ...guideOut]);
for (const part of ['styles', 'pins']) outputs.set(`data/customization-media-${part}.json`, JSON.stringify(slimMedia(read(cfg.customizationMedia), part)) + '\n');
outputs.set('data/customization-pins.json', JSON.stringify({ note: 'Map pins that are customization stores (item counts by type) or magazine scans. Full data: data/leonida-customization.json.', pins: customPins }) + '\n');
for (const l of places) outputs.set(`place/${slugs.get(l.id)}/index.html`, placePage(l));
outputs.set('place/index.html', indexPage());
const lookupIndex = { site: SITE, updated: pinData.updated || null, note: 'Small lookup files for the car-related places. Each entry has its map link, its own page and, where captured, a map picture. Full data: data/leonida-pins.json.', groups: [] };
for (const [gid, g] of Object.entries(STATIC_GROUPS)) {
  const list = places.filter(l => staticGroup(l) === gid).map(facts);
  if (!list.length) continue;
  lookupIndex.groups.push({ id: gid, name: g.name, count: list.length, url: `${SITE}data/lookup/${gid}.json` });
  outputs.set(`data/lookup/${gid}.json`, JSON.stringify({ group: gid, name: g.name, count: list.length, places: list }, null, 1) + '\n');
}
outputs.set('data/lookup/index.json', JSON.stringify(lookupIndex, null, 1) + '\n');
outputs.set('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[SITE, SITE + 'place/', SITE + 'guide/', SITE + 'customize/', SITE + 'llms.txt', ...places.map(l => pageUrl(l.id)), ...[...browseOut.keys(), ...guideOut.keys()].map(p => SITE + p.replace(/index\.html$/, ''))].map(u => `<url><loc>${esc(u)}</loc></url>`).join('\n')}\n</urlset>\n`);

// Pages for places that left the set are removed, so links never point at stale facts.
const keep = new Set(places.map(l => slugs.get(l.id)));
const stale = existsSync(join(ROOT, 'place')) ? readdirSync(join(ROOT, 'place'), { withFileTypes: true }).filter(d => d.isDirectory() && !keep.has(d.name)).map(d => d.name) : [];
const browseFiles = dir => (existsSync(join(ROOT, dir)) ? readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true }).filter(d => d.isFile()).map(d => join(d.parentPath ?? d.path, d.name).slice(ROOT.length + 1).replace(/\\/g, '/')) : []);
const staleBrowse = [...browseFiles('browse'), ...browseFiles('guides')].filter(p => !outputs.has(p));

if (CHECK) {
  const bad = [...outputs].filter(([p, body]) => !existsSync(join(ROOT, p)) || readFileSync(join(ROOT, p), 'utf8') !== body).map(([p]) => p);
  stale.push(...staleBrowse.map(p => '../' + p));
  if (bad.length || stale.length) { console.error(`Out of date: ${[...bad, ...stale.map(s => 'place/' + s + '/ (stale)')].slice(0, 10).join(', ')}${bad.length > 10 ? ' …' : ''}\nRun: node tools/build-pages.mjs`); process.exit(1); }
  console.log(`Pages up to date: ${places.length} places.`);
  process.exit(0);
}
for (const s of stale) rmSync(join(ROOT, 'place', s), { recursive: true, force: true });
for (const p of staleBrowse) rmSync(join(ROOT, p), { force: true });
for (const [p, body] of outputs) { mkdirSync(dirname(join(ROOT, p)), { recursive: true }); writeFileSync(join(ROOT, p), body); }
console.log(`Wrote ${places.length} place pages, ${browseOut.size} browse pages, ${guideOut.size} guide pages, ${lookupIndex.groups.length} lookup files, the customization pin index, the index and sitemap.xml${stale.length ? `; removed ${stale.length} stale` : ''}.`);

// ---------- map pictures ----------
if (IMAGES) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  let made = 0;
  for (const l of places) {
    const out = join(ROOT, 'place', slugs.get(l.id), 'map.jpg');
    if (existsSync(out) && !FORCE) continue;
    await page.goto('about:blank');
    await page.goto(`${BASE.replace(/#.*$/, '')}#v=${Math.round(l.x)},${Math.round(l.y)},4&p=${l.id}&shot=1`);
    await page.waitForSelector('html[data-ready="1"]', { timeout: 60000 });
    await page.evaluate(() => window.LeonidaMap.idle());
    await page.screenshot({ path: out, type: 'jpeg', quality: 72 });
    made++;
  }
  await browser.close();
  console.log(`Captured ${made} map pictures. Run this script again without --images so the pages include them.`);
}
