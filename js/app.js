// Leonida Field Map. Leaflet on GTADB's Yanis v18 tiles; every coordinate in the
// app, its links and its data is GTA VI game-world metres, x east and y north.
// Leaflet takes [lat, lng], so toLL/fromLL pass [y, x].
import { parseState, buildState, searchLocations, MAX_PINS } from './state.js';
import { VERIFY, buildPlaces, staticGroup, assignSlugs, chapterKey, chapterFilters, chapterShort } from './places.js';
import { photosHtml, dropBrokenPhotos } from './custom-media.js';
import { gameBounds, makeLeonidaCRS, makeLeonidaTileLayer, oceanColor } from './leonida-basemap.mjs';

const REPO = 'BattyDev/gta6-map';
// Links point at wherever the page is served (battydev.com in production,
// localhost while testing, a fork's own Pages site).
const SITE = location.protocol.startsWith('http') ? location.origin + location.pathname : 'https://battydev.com/gta6-map/';
// Captions name the public site, also when the map is served locally to make pictures.
const SITE_LABEL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? 'battydev.com/gta6-map' : SITE.replace(/^https?:\/\//, '').replace(/\/(index\.html)?$/, '');
const MINE_KEY = 'g6map.mine.v2';
const OLD_MINE_KEY = 'g6map.mine.v1'; // pins kept on the illustrated stand-in map, in its old pixel grid
const BLIP_LIMIT = 300; // more places than this in view: draw canvas dots instead of icon blips
const LIST_LIMIT = 150;
// The Yanis tiles carry the map's own legend, credits and trailer-frame index as a panel
// east of the playable area (pins reach x 3147). Ocean-coloured cover from here east.
const TILE_PANEL_X = 3700;

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => (/^https?:\/\//i.test(String(u || '')) ? String(u) : null);
const link = (u, text) => (safeUrl(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : '');
const money = n => '$' + Number(n).toLocaleString('en-US');
const toLL = (x, y) => L.latLng(y, x);
const fromLL = ll => ({ x: Math.round(ll.lng), y: Math.round(ll.lat) });

let readyResolve; const ready = new Promise(r => (readyResolve = r));
let pageSlugs = new Map(), lastListIds = [];
let avail = null, chFilters = [], chCounts = {};
let custPins = {}, custFull = null; // customization: small pin index at start, the full file only when a store card asks // chapter availability (data/availability.json)
let cfg, cats, catById, veh = null, media = null, gameplay = null, pinData, locations = [], locById = new Map(), catCounts = {}, mine = [];
let state = parseState('');
let map, baseLayer, markerLayer, dotRenderer, draftMarker = null, markerMode = null;
const markers = new Map(); // key -> marker; keys are 'loc:<id>', 'pin:<i>', 'mine:<i>'
let lastHash = null;

async function loadJson(path) { const r = await fetch(path, { cache: 'no-cache' }); if (!r.ok) throw new Error(path + ' ' + r.status); return r.json(); }

function loadMine(key = MINE_KEY) { try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; } }
function saveMine() { try { localStorage.setItem(MINE_KEY, JSON.stringify(mine)); } catch { /* private mode */ } }

function catOf(id) { return catById[id] || catById.other; }
// Spoiler-free by default: with no cat= in the link nothing is shown until the visitor picks
// categories. cat=all shows everything. A selected place, link pins and the visitor's own pins
// always show, and a search looks everywhere, because the visitor asked for those.
// Categories marked "split" in categories.json (Stunts) also take one filter per sub-category:
// cat=stunts shows every stunt, cat=stunts.stunt-jumps,stunts.races only those two.
const allOn = () => !!state.cats?.includes('all');
function catVisible(id) { const c = state.cats || []; return c.includes('all') || c.includes(id) || (!catById[id] && c.includes('other')); }
let subsByCat = {}; // split category id -> [{ id, name, count }]
const subToken = (catId, sub) => catId + '.' + sub;
const isSubToken = t => { const i = t.indexOf('.'); return i > 0 && !!subsByCat[t.slice(0, i)]; };
function subOn(catId, sub) { return catVisible(catId) || (state.cats || []).includes(subToken(catId, sub)); }
function catPressed(id) { // true, false or 'mixed' (some of a split category's parts)
  if (catVisible(id) || !subsByCat[id]) return catVisible(id);
  const n = subsByCat[id].filter(s => subOn(id, s.id)).length;
  return n === 0 ? false : n === subsByCat[id].length ? true : 'mixed';
}
const placeCatVisible = l => (subsByCat[l.category] ? subOn(l.category, l.sub) : catVisible(l.category));
// Chapter filter: no ch= means every chapter, Unknown included. The selected place always shows.
const chVisible = l => !state.ch || state.ch.includes(chapterKey(l));
const locVisible = l => placeCatVisible(l) && chVisible(l);
const onCats = () => allOn() ? cats.map(c => c.id) : (state.cats || []).filter(id => catById[id] || isSubToken(id));
function setCats(ids) {
  let out = [...new Set(ids)];
  // Every part of a split category on: say it with the category alone.
  for (const [cid, subs] of Object.entries(subsByCat))
    if (!out.includes(cid) && subs.every(s => out.includes(subToken(cid, s.id)))) out = [...out.filter(t => !t.startsWith(cid + '.')), cid];
  else if (out.includes(cid)) out = out.filter(t => !t.startsWith(cid + '.'));
  state.cats = !out.length ? null : cats.every(c => out.includes(c.id)) ? ['all'] : out;
}
const focusZoom = () => cfg.focusZoom ?? 5;

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 1800); }
async function copy(text, msg = 'Link copied') {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch { prompt('Copy this link:', text); }
}

// ---------- data ----------
// The pin export's 99 categories fold into the legend's chips: a chip's "from" lists
// export category ids, "fromGroups" whole export groups; "from" wins.
function buildLocations(curated) {
  locations = buildPlaces(pinData, cats, curated, veh, avail);
  subsByCat = {};
  for (const c of cats) if (c.split) {
    const m = new Map();
    for (const l of locations) if (l.category === c.id && l.sub) { const s = m.get(l.sub) || { id: l.sub, name: l.subName || l.sub, count: 0 }; s.count++; m.set(l.sub, s); }
    subsByCat[c.id] = [...m.values()].sort((a, b) => b.count - a.count);
  }
  chFilters = chapterFilters(avail); chCounts = {};
  for (const l of locations) { const k = chapterKey(l); chCounts[k] = (chCounts[k] || 0) + 1; }
  locById = new Map(locations.map(l => [l.id, l]));
  pageSlugs = assignSlugs(locations.filter(staticGroup)); // the car places that have a plain page (place/<slug>/)
  catCounts = {};
  for (const l of locations) { const k = catById[l.category] ? l.category : 'other'; catCounts[k] = (catCounts[k] || 0) + 1; }
}

// ---------- URL state ----------
function currentView() { const c = fromLL(map.getCenter()); return { x: c.x, y: c.y, z: map.getZoom() }; }
function shareUrl(st = state) { return SITE + '#' + buildState(st); }
function writeHash() {
  if (demo) return; // the tour's stops are not the visitor's view
  state.view = currentView();
  const h = buildState(state);
  if (h === lastHash) return;
  lastHash = h;
  history.replaceState(null, '', '#' + h);
}
const writeHashSoon = (() => { let t; return () => { clearTimeout(t); t = setTimeout(writeHash, 150); }; })();

function applyState(st, { fly = false } = {}) {
  state = st;
  document.body.classList.toggle('shot', state.shot);
  $('#search').value = state.q;
  map.invalidateSize();

  const sel = state.select && locById.get(state.select);
  let target = null;
  if (state.view) target = { ll: toLL(state.view.x, state.view.y), z: state.view.z ?? Math.max(map.getZoom(), focusZoom()) };
  else if (sel) target = { ll: toLL(sel.x, sel.y), z: focusZoom() };
  else if (state.pins.length === 1) target = { ll: toLL(state.pins[0].x, state.pins[0].y), z: focusZoom() };
  if (target) map[fly ? 'flyTo' : 'setView'](target.ll, target.z, { animate: fly });
  else if (state.pins.length > 1) map.fitBounds(L.latLngBounds(state.pins.map(p => toLL(p.x, p.y))).pad(0.3), { maxZoom: focusZoom() });
  else map.fitBounds(gameBounds);

  // Open the popup of whatever the link is about (not in shot mode: the caption covers it).
  // A link opened on a smaller screen may leave its pin just off the edge: pan it in.
  const focus = sel || (state.pins.length === 1 ? state.pins[0] : null);
  if (focus && !map.getBounds().pad(-0.1).contains(toLL(focus.x, focus.y))) map.panTo(toLL(focus.x, focus.y), { animate: false });
  renderChips(); renderMarkers(); renderList(); renderCaption();
  // autoPan is off so the popup never moves the view away from what the link says.
  const key = sel ? 'loc:' + sel.id : state.pins.length === 1 ? 'pin:0' : null;
  const m = key && markers.get(key);
  // On phones the view can't match the sender's screen anyway, so let the popup pan into view there.
  const narrow = matchMedia('(max-width: 760px)').matches;
  if (m && !state.shot && map.getBounds().contains(m.getLatLng())) openPopupInPlace(m, narrow);
  writeHash();
}

// ---------- map ----------
function buildMap() {
  const bounds = L.latLngBounds(gameBounds);
  map = L.map('map', {
    crs: makeLeonidaCRS(L), minZoom: cfg.minZoom ?? 0, maxZoom: cfg.maxZoom ?? 7, zoomSnap: 0.25, zoomDelta: 0.5,
    wheelPxPerZoomLevel: 90, attributionControl: true, doubleClickZoom: false, // double-click drops a pin instead maxBounds: bounds.pad(0.25), maxBoundsViscosity: 0.8,
  });
  map.getContainer().style.backgroundColor = oceanColor;
  map.attributionControl.setPrefix(false).addAttribution('Fan-made, unofficial. <a href="https://github.com/' + REPO + '">Source on GitHub</a>');
  // The tile layer adds the GTADB / YANIS v18 CC BY 4.0 credit itself; the full list is in the credits sheet.
  map.attributionControl.addAttribution('Pins: GTA6Help (CC BY 4.0), GTAVIMap, GTADB. Images &copy; Rockstar Games. <button type="button" data-open-credits>Sources &amp; Credits</button>');
  baseLayer = makeLeonidaTileLayer(L, cfg.tiles?.root ? { root: cfg.tiles.root } : {}).addTo(map);
  map.createPane('mask').style.zIndex = 250; // over the tiles, under every marker
  L.rectangle([[-16384, TILE_PANEL_X], [16384, 16384]], { pane: 'mask', stroke: false, fillColor: oceanColor, fillOpacity: 1, interactive: false }).addTo(map);
  dotRenderer = L.canvas({ padding: 0.3 });
  markerLayer = L.layerGroup().addTo(map);
  map.fitBounds(bounds);
  map.on('moveend', () => { syncMarkers(); if (!state.q) renderList(); writeHashSoon(); });
  let hover = null;
  map.on('mousemove', e => {
    if (hover) return;
    hover = requestAnimationFrame(() => { hover = null; const p = fromLL(e.latlng); $('#coords').textContent = `x ${p.x}, y ${p.y}`; $('#zone-name').textContent = zoneAt(p); });
  });
  // A new pin needs a double click or double tap, so a stray click or tap while panning drops nothing.
  // A lone click on open map hints at that, unless it was only closing a card (or is half of a double).
  let hintTimer = 0, popupClosedAt = 0, hints = 0;
  map.on('popupclose', () => { popupClosedAt = Date.now(); });
  map.on('click', () => {
    if (Date.now() - popupClosedAt < 400 || hints >= 3) return;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { hints++; toast(matchMedia('(pointer: coarse)').matches ? 'Double-tap to drop a pin' : 'Double-click to drop a pin'); }, 350);
  });
  map.on('dblclick', e => { clearTimeout(hintTimer); openDraft(fromLL(e.latlng)); });
}

function blipHtml(c, extra = '') { return `<span class="blip ${extra}" style="--c:${c.color}"><i class="bi ${c.icon}"></i></span>`; }

// District under the cursor, from the nearest sourced place within 900 m. No hand-placed labels.
function zoneAt(p) {
  let best = '', bestD = 900 ** 2;
  for (const l of locations) {
    if (!l.zone) continue;
    const d = (l.x - p.x) ** 2 + (l.y - p.y) ** 2;
    if (d < bestD) { bestD = d; best = l.zone; }
  }
  return best;
}

function pinIcon(cat, extra = '') {
  const c = catOf(cat);
  return L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], popupAnchor: [0, -14], html: blipHtml(c, extra) });
}

// ---------- popups and cards ----------
const RATINGS = [['speed', 'Speed'], ['acceleration', 'Acceleration'], ['asphaltHandling', 'Handling'], ['offRoadHandling', 'Off-road'], ['strength', 'Strength']];
const vehicleName = id => veh?.vehicles?.[id]?.name || id;
let shopVehicle = null; // set when a vehicle card opens its mod shop: that shop's card leads with this car's upgrades

function statBars(r) {
  const scale = veh.ratingsScale || 10;
  return '<div class="stats">' + RATINGS.filter(([k]) => Number.isFinite(r[k])).map(([k, n]) =>
    `<div class="stat"><span>${n}</span><i style="--v:${Math.max(0, Math.min(100, r[k] / scale * 100)).toFixed(0)}%"></i><b>${r[k].toFixed(1)}</b></div>`).join('') + '</div>';
}

// ---------- images ----------
// Pictures are linked from where they were published, never copied. A host listed in map.json
// images.embed is shown inline (lazy <img> inside popup HTML that is only built when the popup
// opens); any other host, where the right to embed is unclear, becomes a credited link to the
// original page. Every picture carries "(c) Rockstar Games", its publisher or recorder, and its
// source link; a broken image turns into a source link (see the error listener in wire()).
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const embeddable = u => (cfg.images?.embed || []).some(h => hostOf(u) === h || hostOf(u).endsWith('.' + h));
const rights = by => `Game imagery &copy; Rockstar Games${by ? '. ' + esc(by) : ''}.`;

function figure(url, { label, by, source, kind = 'shot', what = 'picture' }) {
  const src = safeUrl(source) || safeUrl(url);
  const cap = `<figcaption>${esc(label)}<small>${rights(by)}</small>${link(src, 'Original page')}</figcaption>`;
  if (!safeUrl(url)) return src ? `<figure class="media media-${kind}"><a class="media-missing" href="${esc(src)}" target="_blank" rel="noopener noreferrer">No image here. Open the source</a>${cap}</figure>` : '';
  if (!embeddable(url)) return `<figure class="media media-linked"><a class="media-link" href="${esc(src)}" target="_blank" rel="noopener noreferrer">View the ${esc(what)} on <b>${esc(hostOf(src))}</b></a>${cap}</figure>`;
  return `<figure class="media media-${kind}"><img src="${esc(url)}" alt="${esc(label)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-source="${esc(src)}">${cap}</figure>`;
}

// Linked (not embedded) shots that share a page and credit collapse into one link: [ref, count].
function dedupeLinked(shots) {
  const out = [], seen = new Map();
  for (const r of shots) {
    if (embeddable(r.url)) { out.push([r, 1]); continue; }
    const k = (r.sourceUrl || r.url) + '|' + (r.credit || '');
    if (seen.has(k)) seen.get(k)[1]++; else { const e = [r, 1]; seen.set(k, e); out.push(e); }
  }
  return out;
}

// Gameplay references: images as pictures (or links, per the embed policy), clips and pages as links.
function refsHtml(list, label, note = '') {
  if (!list?.length) return '';
  const shots = list.filter(r => r.type === 'image' && safeUrl(r.url));
  const inline = shots.filter(r => embeddable(r.url)).length;
  const links = list.filter(r => r.type !== 'image' && safeUrl(r.url)).map(r => {
    const orig = safeUrl(r.sourceUrl) && r.sourceUrl !== r.url ? ` ${link(r.sourceUrl, 'Original page')}` : '';
    return `${link(r.url, r.type === 'video' ? 'Video clip' : 'Source page')}${r.credit ? ` by ${esc(r.credit)}` : ''}${orig}`;
  });
  const evidence = r => r.evidence ? r.evidence.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()) : label;
  return `<div class="scope">${esc(label)}</div>${note ? `<p class="note">${esc(note)}</p>` : ''}`
    + (shots.length ? `<div class="gallery${inline > 1 ? ' two' : ''}">${dedupeLinked(shots).map(([r, n]) => figure(r.url, { label: evidence(r), by: r.credit ? 'Captured by ' + r.credit : '', source: r.sourceUrl, what: n > 1 ? `${n} screenshots` : 'screenshot' })).join('')}</div>` : '')
    + (links.length ? `<p class="links">${links.join('<br>')}<small>${rights('')}</small></p>` : '');
}

const catalogBy = 'Published by LeonidaPedia';

// Willie's Mystery Paint Job, finished, by exact vehicle id; else the stock model's example, labelled as such.
function willieHtml(vehicleId, baseId) {
  const lib = gameplay?.williesLiveries || {};
  const exact = lib[vehicleId], base = !exact && baseId && lib[baseId];
  if (!exact && !base) return '';
  const w = veh?.williesCreations, shop = w && locById.get(w.shopPinId);
  const name = vehicleName(exact ? vehicleId : baseId);
  return `<div class="card willie">${refsHtml(exact || base, exact ? `Willie's Mystery Paint Job, finished on the ${name}` : `Willie's Mystery Paint Job on a stock ${name}`,
    exact ? '' : 'A base-model example: this exact car may not be eligible, and every paint job is a surprise.')}
    ${shop ? `<p class="links"><button type="button" class="textlink" data-act="goto" data-id="${esc(shop.id)}">${esc(shop.title)}</button></p>` : ''}</div>`;
}

function vehicleCard(id) {
  const vp = veh?.vehiclePins?.[id]; if (!vp) return '';
  const v = vp.vehicleId && veh.vehicles?.[vp.vehicleId];
  const out = ['<div class="card">'];
  // Catalog card: the exact id's own image (a named standout shows its variant). Base-model ids, or a
  // standout without its own image, are labelled as base-model references.
  const isBase = vp.statScope === 'base_model_reference';
  const own = media?.vehicles?.[vp.vehicleId], baseImg = !own && v?.baseVehicleId && media?.vehicles?.[v.baseVehicleId];
  const img = own || baseImg;
  if (img) out.push(figure(img.imageUrl, { kind: 'card', label: isBase || baseImg ? `Base-model reference: ${img.name}` : `Menu card: ${img.name}`, by: catalogBy, what: 'catalog card', source: img.sourceUrl }));
  if (v) {
    out.push(`<h4>${esc(v.name)}${v.class ? `<small>${esc(v.class)}</small>` : ''}</h4>`);
    if (v.ratings) {
      const base = v.baseVehicleId && veh.vehicles[v.baseVehicleId];
      out.push(`<div class="scope">${vp.statScope === 'standout_preset' ? 'Menu ratings for this exact car' : `Menu ratings for the base ${esc(base?.name || 'model')}, for reference`}</div>`, statBars(v.ratings), `<p class="credit-line">Ratings: ${link(veh.sources?.vehicleMenu, 'LeonidaPedia')} vehicle-menu data${veh.sources?.vehicleMenuBuild ? `, game build ${esc(veh.sources.vehicleMenuBuild)}` : ''}.</p>`);
    }
  }
  if (vp.appearance) out.push(`<p>${esc(vp.appearance)}</p>`);
  if (vp.locationDetail) out.push(`<p>Found at ${esc(vp.locationDetail)}.</p>`);
  if (vp.unlock) out.push(`<p>Unlock: ${esc(vp.unlock)}</p>`);
  if (Number.isFinite(vp.registrationPrice)) out.push(`<p>Registration ${money(vp.registrationPrice)}</p>`);
  // Gameplay views by exact vehicle id only, so a named standout never borrows another car's shots.
  out.push(refsHtml(gameplay?.vehicleSpawns?.[vp.vehicleId], 'Where it turns up'));
  const links = [link(vp.mediaUrl, 'Photos'), vp.sourceUrl ? `${link(vp.sourceUrl, 'Source')} <small>${esc(hostOf(vp.sourceUrl))}</small>` : ''].filter(Boolean);
  const shop = vp.dedicatedShopPinId && locById.get(vp.dedicatedShopPinId);
  if (shop) links.unshift(`<button type="button" class="textlink" data-act="goto" data-id="${esc(shop.id)}" data-vehicle="${esc(vp.vehicleId || '')}">Its mod shop: ${esc(shop.title)}</button>`);
  if (links.length) out.push(`<p class="links">${links.join(' ')}</p>`);
  out.push('</div>', willieHtml(vp.vehicleId, v?.baseVehicleId));
  return out.join('');
}

// Wildlife pins: catalog card plus sightings, which are search references for the area.
function animalCard(id) {
  const aid = media?.animalPins?.[id], a = aid && media.animals?.[aid]; if (!a) return '';
  return `<div class="card">${figure(a.imageUrl, { kind: 'card', label: `Wildlife card: ${a.name}`, by: catalogBy, what: 'catalog card', source: a.sourceUrl })}
    ${refsHtml(gameplay?.animalSightings?.[aid], 'Sightings', 'Search references: it can spawn anywhere in this area, not only at this pin.')}</div>`;
}

function weaponCard(id) {
  const wid = media?.weaponPins?.[id], w = wid && media.weapons?.[wid]; if (!w) return '';
  return `<div class="card">${figure(w.imageUrl, { kind: 'card', label: `Weapon card: ${w.name}`, by: catalogBy, what: 'catalog card', source: w.sourceUrl })}</div>`;
}

// Any place: its location screenshot, an approach reference, and a guide for its whole category.
function placeMedia(item) {
  const photo = media?.pinPhotos?.[item.id];
  const out = [];
  if (photo) out.push(figure(photo.imageUrl, { label: 'Location screenshot', by: 'Published by GTA6Help', source: photo.sourceUrl, what: 'screenshot' }));
  out.push(refsHtml(gameplay?.approaches?.[item.id], 'How to get there'));
  out.push(refsHtml(gameplay?.categoryGuides?.[item.sub], `Guide to all ${(item.subName || 'of these').toLowerCase()}`));
  const html = out.join('');
  return html ? `<div class="card">${html}</div>` : '';
}

function shopCard(id) {
  const s = veh?.shops?.[id]; if (!s) return '';
  const out = ['<div class="card">', `<h4>${esc(s.specialty || 'Mod shop')}${s.edition === 'ultimate' ? '<small>Ultimate Edition</small>' : ''}</h4>`];
  if (s.offerHighlights?.length) out.push(`<p>${s.offerHighlights.map(esc).join(', ')}</p>`);
  const all = (veh.upgradeObservations || []).filter(o => o.shopPinId === id);
  // Opened from a vehicle card: that exact vehicle's upgrades first, then the rest.
  const mineFirst = shopVehicle ? all.filter(o => o.vehicleId === shopVehicle) : [];
  const groups = [[mineFirst, `Upgrades seen on the ${vehicleName(shopVehicle)}`], [all.filter(o => !mineFirst.includes(o)), mineFirst.length ? 'Other upgrades seen here' : 'Upgrades seen here']];
  if (shopVehicle && !mineFirst.length && all.length) out.push(`<div class="scope">No upgrades recorded for the ${esc(vehicleName(shopVehicle))} here yet.</div>`);
  for (const [obs, head] of groups) {
    if (!obs.length) continue;
    out.push(`<div class="scope">${esc(head)}</div><ul class="upgrades">`);
    for (const o of obs) {
      const delta = Object.entries(o.ratingDelta || {}).map(([k, d]) => `${d > 0 ? '+' : ''}${d} ${(RATINGS.find(r => r[0] === k)?.[1] || k).toLowerCase()}`).join(', ');
      const price = Number.isFinite(o.observedPrice) ? money(o.observedPrice) + (o.listedPrice && o.listedPrice !== o.observedPrice ? ` (listed ${money(o.listedPrice)})` : '') : '';
      out.push(`<li><b>${esc(o.name)}</b> on the ${esc(vehicleName(o.vehicleId))}${price ? ', ' + price : ''}${delta ? `<br><small>${esc(delta)}${o.menu ? ', ' + esc(o.menu) : ''}</small>` : ''} ${link(o.videoUrl, 'Video')} ${link(o.sourceUrl, 'Source')}</li>`);
    }
    out.push('</ul>');
  }
  const w = veh.williesCreations;
  if (w && w.shopPinId === id) {
    out.push(`<p><b>${esc(w.name)}</b>${w.menu ? ` in ${esc(w.menu)}` : ''}${Number.isFinite(w.listedPrice) ? `, ${money(w.listedPrice)} before discounts` : ''}, Ultimate Edition. ${w.revealedAfterPurchase ? 'The paint is revealed after you buy it.' : ''} ${link(w.showcaseUrl, 'Showcase')} ${link(veh.sources?.ultimateEdition, 'Ultimate Edition')} ${link(veh.sources?.williesGuide, "Willie's guide")}</p>`);
    // Finished liveries, each shown on the stock model it was captured on.
    for (const [vid, list] of Object.entries(gameplay?.williesLiveries || {})) out.push(refsHtml(list, `Finished on a stock ${vehicleName(vid)}`));
    out.push(refsHtml(gameplay?.williesGallery, 'More liveries'));
    if (!gameplay) { const pv = (w.previews || []).map(p => link(p.mediaUrl, vehicleName(p.vehicleId))).filter(Boolean); if (pv.length) out.push(`<p class="links">Base-model examples: ${pv.join(' ')}</p>`); }
  }
  if (safeUrl(s.partsFinderUrl)) out.push(`<p class="links">${link(s.partsFinderUrl, 'Parts finder')} <small>External, by GTA 6 Cars</small></p>`);
  out.push(`<p class="credit-line">Shop details: ${link(veh.sources?.shopGuide, 'Guías GTA 6')} and ${link(veh.sources?.menus, 'NiaMeowDB')}; each upgrade links its own source.</p>`);
  out.push('</div>');
  return out.join('');
}

// When the place's documented route opens, and what it still needs. Unknown is said plainly.
function availHtml(item) {
  const a = item.avail;
  if (!a) return '<p class="avail avail-unknown"><span class="chap">Chapter unknown</span> No documented route yet.</p>';
  const ev = avail?.evidence?.[a.evidence] || [a.evidence, ''];
  const steps = Object.entries(avail?.milestones || {}).filter(([k]) => a.milestones?.[k]).map(([k, name]) => `<dt>${esc(name)}</dt><dd>${esc(a.milestones[k])}</dd>`).join('');
  const cutoff = 'cutoff' in a ? `<dt>Last chance</dt><dd>${a.cutoff ? esc(a.cutoff) : 'Unknown: the trigger is missable.'}</dd>` : '';
  return `<div class="avail"><p><span class="chap${a.evidence === 'reported' ? ' is-reported' : ''}">${esc(a.label)}</span> <b>${esc(a.trigger?.text || '')}</b></p>
    ${a.condition ? `<p>${esc(a.condition)}</p>` : ''}${steps || cutoff ? `<dl>${steps}${cutoff}</dl>` : ''}
    <p class="links" title="${esc(ev[1])}">${link(a.source, `${ev[0]} · ${hostOf(a.source)}`)} <small>${a.checked ? 'checked ' + esc(a.checked) : 'source not re-read'}</small></p></div>`;
}

// ---------- customization on store and magazine pins ----------
const TYPE_LABEL = { headwear: 'Headwear', tops: 'Tops', jackets: 'Jackets', bottoms: 'Bottoms', shorts: 'Shorts', 'one-pieces': 'One-pieces', sets: 'Sets', swimwear: 'Swimwear', shoes: 'Shoes', eyewear: 'Eyewear', jewelry: 'Jewelry', watches: 'Watches', masks: 'Masks', accessories: 'Accessories', other: 'Other gear', hair: 'Hair', 'facial-hair': 'Facial hair', 'hair-color': 'Hair color', makeup: 'Makeup', nails: 'Nails', tattoo: 'Tattoos', piercing: 'Piercings', grillz: 'Grillz' };
const custUrl = qs => `${SITE}customize/?${qs}`;
function custHtml(pinId) {
  const c = custPins[pinId]; if (!c) return '';
  const mag = c.magazine ? `<div class="cust mag"><p><span class="chap">Magazine style</span> <b>${esc(c.magazine.unlocks.join(' & '))}</b></p>
    <p>${esc(c.magazine.family)}. Scan it here, then apply the look at ${c.magazine.applyAt === 'hair' ? 'a salon' : 'a tattoo parlor'}.</p>
    ${c.magazine.prerequisite ? `<p><small>Reported prerequisite: ${esc(c.magazine.prerequisite)}</small></p>` : ''}
    <p class="links"><a href="${esc(custUrl('view=magazines&mag=' + encodeURIComponent(c.magazine.id)))}">Unlocks and where to apply</a></p></div>` : '';
  const stores = (c.stores || []).filter(s => Object.keys(s.counts).length).map(s => `<div class="cust"><p><span class="chap">Customization</span> <b>${esc(s.name)}</b>${s.ultimate ? ' <small>Ultimate Edition</small>' : ''}</p>
    ${s.scopes.includes('retailer') ? '<p><small>Chain listing: branch stock varies.</small></p>' : ''}
    ${Object.entries(s.counts).sort((a, b) => b[1] - a[1]).map(([t, n]) => `<details class="cust-type" data-store="${esc(s.id)}" data-type="${esc(t)}"><summary>${esc(TYPE_LABEL[t] || t)} <small>${n}</small></summary><ul class="cust-list"><li><small>Loading…</small></li></ul></details>`).join('')}
    <p class="links"><a href="${esc(custUrl('view=stores&shop=' + encodeURIComponent(s.id)))}">Everything at ${esc(s.name)}</a></p></div>`).join('');
  return mag + stores;
}
// A type opened in a store card lists its items; each opens the item's page, which links back here.
async function fillCustList(det) {
  if (det.dataset.filled) return;
  det.dataset.filled = '1';
  custFull ||= loadJson(cfg.customization);
  const d = await custFull, sid = det.dataset.store, type = det.dataset.type;
  const rows = d.items.filter(it => it.type === type && it.offers?.some(o => o.storeId === sid));
  const price = it => it.offers.find(o => o.storeId === sid)?.price;
  det.querySelector('.cust-list').innerHTML = rows.map(it => `<li><a href="${esc(custUrl('item=' + encodeURIComponent(it.id)))}">${esc(it.name)}</a> <small>${esc(it.characters?.length ? it.characters.map(c => c[0].toUpperCase() + c.slice(1)).join(' & ') : 'Either')}${Number.isFinite(price(it)) ? ' · ' + money(price(it)) : ''}</small></li>`).join('');
}

// Watches and trading cards: photo links, from a file fetched the first time one of those cards opens.
let pinMedia = null;
const hasPinMedia = l => l.sub === 'luxury-watches' || /^cards-/.test(l.sub || '');
async function fillPinPhotos(popup) {
  const box = popup.getElement()?.querySelector('.pin-photos[data-pin]'); if (!box) return;
  const id = box.dataset.pin;
  try {
    const m = await (pinMedia ||= loadJson(cfg.pinMedia));
    const html = m.pins[id] ? '<h4>Photo</h4>' + photosHtml(m, m.pins[id]) : '<p><small>No verified photo yet.</small></p>';
    for (const b of document.querySelectorAll('.pin-photos[data-pin]')) if (b.dataset.pin === id) { b.innerHTML = html; b.removeAttribute('data-pin'); }
  } catch { pinMedia = null; box.remove(); }
}

function popupHtml(item, kind, idx) {
  const c = catOf(item.category);
  const meta = esc((item.subName || c.name) + (item.region ? ' in ' + item.region : '')) + `<br>x ${Math.round(item.x)}, y ${Math.round(item.y)}`;
  const v = kind === 'loc' && VERIFY[item.verification];
  const badge = kind === 'loc' ? (v ? `<span class="tag ${v[1]}" title="${esc(v[2])}">${esc(v[0])}</span>` : item.verified ? '<span class="tag tag-verified">Verified</span>' : '')
    : kind === 'pin' ? '<span class="tag tag-link">Shared</span>' : '<span class="tag tag-mine">My pin</span>';
  const cards = kind === 'loc' ? availHtml(item) + custHtml(item.id) + (hasPinMedia(item) ? `<div class="pin-photos" data-pin="${esc(item.id)}"><p><small>Looking for a photo…</small></p></div>` : '') + vehicleCard(item.id) + animalCard(item.id) + weaponCard(item.id) + shopCard(item.id) + placeMedia(item) : '';
  const page = kind === 'loc' && pageSlugs.get(item.id);
  const fix = kind === 'loc' ? `https://github.com/${REPO}/issues/new?${new URLSearchParams({ template: 'correction.yml', title: `[Fix] ${item.title}`, place: item.id })}` : '';
  const extra = kind === 'loc' ? `<p class="links">${page ? `${link(SITE + 'place/' + page + '/', 'Details page')} ` : ''}${link(fix, 'Wrong spot?')}</p>` : '';
  const src = item.source ? `<p class="links">${link(item.source, item.origin ? 'Open the source pin' : 'Where this came from')}${item.lastChecked ? ` <small>Source checked ${esc(item.lastChecked)}</small>` : ''}${v && v[1] === 'tag-approx' ? ` <small>${esc(v[2])}</small>` : ''}</p>` : '';
  return `<div class="pop"><h3>${esc(item.title || 'Dropped pin')}${badge}</h3><div class="meta">${meta}</div>
    ${item.note ? `<p>${esc(item.note)}</p>` : ''}${cards}${src}${extra}
    <div class="row"><button class="btn primary" data-act="copy" data-kind="${kind}" data-idx="${esc(idx)}"><i class="bi bi-link-45deg"></i>Copy link</button>
    ${kind !== 'loc' ? `<button class="btn" data-act="submit" data-kind="${kind}" data-idx="${esc(idx)}"><i class="bi bi-send"></i>Submit</button>` : ''}
    ${kind === 'pin' ? `<button class="btn" data-act="keep" data-idx="${idx}"><i class="bi bi-bookmark"></i>Save</button>` : ''}
    ${kind === 'mine' ? `<button class="btn" data-act="forget" data-idx="${idx}"><i class="bi bi-trash"></i></button>` : ''}</div></div>`;
}

function itemFor(kind, idx) {
  if (kind === 'loc') return locById.get(idx);
  if (kind === 'pin') { const p = state.pins[+idx]; return p && { ...p, category: p.cat }; }
  if (kind === 'mine') return mine[+idx];
}

// ---------- markers ----------
// Only what is in view gets a marker. Crowded views draw the export's places as canvas
// dots (10,000+ icon markers would stall the page); shared, kept and selected pins stay blips.
function wantedMarkers() {
  const b = map.getBounds().pad(0.25), want = new Map();
  let locCount = 0;
  if (state.cats) for (const l of locations) if (locVisible(l) && b.contains(toLL(l.x, l.y))) { want.set('loc:' + l.id, ['loc', l, l.id]); locCount++; }
  const sel = state.select && locById.get(state.select);
  if (sel && !want.has('loc:' + sel.id)) { want.set('loc:' + sel.id, ['loc', sel, sel.id]); locCount++; }
  mine.forEach((p, i) => want.set('mine:' + i, ['mine', p, i]));
  state.pins.forEach((p, i) => want.set('pin:' + i, ['pin', { ...p, category: p.cat }, i]));
  return { want, locCount };
}

function makeMarker(kind, item, idx, mode) {
  const c = catOf(item.category);
  const sel = kind === 'loc' && state.select === idx;
  const m = kind === 'loc' && mode !== 'blip' && !sel
    ? L.circleMarker(toLL(item.x, item.y), { renderer: dotRenderer, radius: mode === 'dot-far' ? 2.75 : 4.5, color: '#08060a', weight: 1, opacity: 0.8, fillColor: c.color, fillOpacity: 0.95 })
    : L.marker(toLL(item.x, item.y), { icon: pinIcon(item.category, (kind === 'pin' ? 'link-pin' : '') + (sel ? ' is-selected' : '')), title: item.title || 'Pin', riseOnHover: true, zIndexOffset: sel ? 1000 : kind === 'loc' ? 0 : 500 });
  m.bindPopup(() => popupHtml(item, kind, idx), { maxWidth: 320, maxHeight: 440, autoPanPaddingTopLeft: L.point(10, 80), autoPanPaddingBottomRight: L.point(10, 70) }).addTo(markerLayer);
  m.on('popupopen', e => e.popup.getElement().style.setProperty('--c', c.color));
  if (kind === 'loc') m.on('click', () => { shopVehicle = null; state.select = idx; writeHashSoon(); renderList(); });
  return m;
}

function syncMarkers(rebuild = false) {
  const { want, locCount } = wantedMarkers();
  const mode = locCount <= BLIP_LIMIT ? 'blip' : map.getZoom() < 3 ? 'dot-far' : 'dot';
  if (mode !== markerMode) { rebuild = true; markerMode = mode; }
  let reopen = null;
  if (rebuild) {
    for (const [k, m] of markers) if (m.isPopupOpen()) reopen = k;
    markerLayer.clearLayers(); markers.clear();
  }
  for (const [k, m] of markers) if (!want.has(k) && !m.isPopupOpen()) { markerLayer.removeLayer(m); markers.delete(k); }
  for (const [k, [kind, item, idx]] of want) if (!markers.has(k)) markers.set(k, makeMarker(kind, item, idx, mode));
  const m = reopen && markers.get(reopen);
  if (m) openPopupInPlace(m);
}

// Opens a marker's popup without moving the map, capped to the room above the marker
// so a tall vehicle card scrolls instead of running off the top of the screen.
function openPopupInPlace(m, autoPan = false) {
  const o = m.getPopup().options;
  // Phones may pan (autoPan), so give the card most of the screen; otherwise fit the room above the pin.
  o.maxHeight = autoPan ? Math.max(240, Math.min(520, innerHeight - 220)) : Math.max(160, Math.min(440, map.latLngToContainerPoint(m.getLatLng()).y - 150));
  o.autoPan = autoPan; m.openPopup(); o.autoPan = true;
}
const renderMarkers = () => syncMarkers(true);

// ---------- panel ----------
function renderChips() {
  const n = { ...catCounts };
  for (const l of [...mine, ...state.pins.map(p => ({ category: p.cat }))]) { const k = catById[l.category] ? l.category : 'other'; n[k] = (n[k] || 0) + 1; }
  $('#chapters').innerHTML = chFilters.map(f => `<button type="button" class="chip ch-chip" data-ch="${f.id}"${f.hint ? ` title="${esc(f.hint)}"` : ''} aria-pressed="${!state.ch || state.ch.includes(f.id)}"><span class="n">${esc(f.name)}</span> <small>${(chCounts[f.id] || 0).toLocaleString('en-US')}</small></button>`).join('');
  $('#chips').innerHTML = cats.map(c => `<button type="button" class="chip" data-cat="${c.id}" aria-pressed="${catPressed(c.id)}" >${blipHtml(c)}<span class="n">${esc(c.name)}</span> <small>${(n[c.id] || 0).toLocaleString('en-US')}</small></button>`).join('');
  // A split category's parts appear under the legend while any of it is on.
  $('#subchips').innerHTML = cats.filter(c => subsByCat[c.id] && catPressed(c.id)).map(c => `<div class="subgroup"><h3>${blipHtml(c)}${esc(c.name)}</h3><div class="chips" role="group" aria-label="${esc(c.name)} by type. Shift-click to show only one.">${
    subsByCat[c.id].map(s => `<button type="button" class="chip sub-chip" data-cat="${c.id}" data-sub="${esc(s.id)}" aria-pressed="${subOn(c.id, s.id)}"><span class="n">${esc(s.name)}</span> <small>${s.count.toLocaleString('en-US')}</small></button>`).join('')}</div></div>`).join('');
}

// With a search: matches anywhere on the map, title hits first. Without: what is in view, nearest the centre first.
function renderList() {
  const rows = [];
  const push = (item, kind, idx, label) => rows.push({ item, kind, idx, label });
  const q = state.q.toLowerCase();
  state.pins.forEach((p, i) => push({ ...p, category: p.cat }, 'pin', i, 'Shared with you'));
  mine.forEach((p, i) => push(p, 'mine', i, 'My pin'));
  let locs;
  if (q) locs = searchLocations(locations, state.q).filter(l => chVisible(l) || l.id === state.select);
  else {
    const b = map.getBounds(), c = fromLL(map.getCenter());
    locs = locations.filter(l => (locVisible(l) || l.id === state.select) && b.contains(toLL(l.x, l.y)))
      .sort((a, z) => ((a.x - c.x) ** 2 + (a.y - c.y) ** 2) - ((z.x - c.x) ** 2 + (z.y - c.y) ** 2));
  }
  locs.forEach(l => push(l, 'loc', l.id, l.zone || ''));
  const shown = rows.filter(r => r.kind === 'loc' || !q || [r.item.title, r.item.note].join(' ').toLowerCase().includes(q));
  $('#list-count').textContent = `${shown.length.toLocaleString('en-US')} place${shown.length === 1 ? '' : 's'}${q ? '' : ' in view'}`;
  $('#clear-link-pins').hidden = !state.pins.length;
  lastListIds = shown.filter(r => r.kind === 'loc' && pageSlugs.has(r.idx)).map(r => r.idx);
  $('#make-guide').hidden = !lastListIds.length;
  const more = shown.length > LIST_LIMIT ? `<li class="empty">Showing the first ${LIST_LIMIT}. ${q ? 'Add a word or turn off categories to narrow it.' : 'Zoom in, search or turn off categories to narrow it.'}</li>` : '';
  $('#list').innerHTML = shown.length ? shown.slice(0, LIST_LIMIT).map(r => {
    const c = catOf(r.item.category);
    const sel = r.kind === 'loc' && state.select === r.idx ? ' is-selected' : '';
    const kind = (r.item.subName || c.name).toLowerCase() + (r.kind === 'loc' && r.item.avail ? ' · ' + chapterShort(r.item) : '');
    return `<li><button type="button" class="${sel}" data-kind="${r.kind}" data-idx="${esc(r.idx)}" >${blipHtml(c, r.kind === 'pin' ? 'link-pin' : '')}
      <span><b>${esc(r.item.title || 'Dropped pin')}</b><small>${esc(r.label ? r.label + ', ' + kind : kind)}</small></span></button></li>`;
  }).join('') + more : `<li class="empty">${q ? 'Nothing matches.' : !state.cats ? 'Spoiler-free: nothing is shown yet. Pick categories above, or search for one thing.' : 'Nothing logged in view. Double-click (or double-tap) where you found something to drop a pin, then send the link or submit it.'}</li>`;
  renderSpoilerNote();
}

// The first-visit note: the map starts empty on purpose, so say so and offer the filters.
function renderSpoilerNote() {
  const show = !demo && !state.cats && !state.select && !state.pins.length && !state.q && !state.shot && !mine.length;
  $('#spoiler-note').hidden = !show;
}

function renderCaption() {
  const cap = $('#caption');
  cap.hidden = !state.shot;
  if (!state.shot) return;
  const sel = state.select && locById.get(state.select);
  const subject = sel || (state.pins.length === 1 ? { ...state.pins[0], category: state.pins[0].cat } : null);
  const title = subject ? subject.title || 'Dropped pin' : state.pins.length ? `${state.pins.length} pins` : cfg.title;
  const zone = subject && (subject.zone || zoneAt(subject));
  const where = subject ? (subject.subName || catOf(subject.category).name) + (zone ? ' in ' + zone : '') + ', ' : '';
  cap.innerHTML = `<b>${esc(title)}</b>${subject?.note ? `<div>${esc(subject.note)}</div>` : ''}<small>${esc(where + SITE_LABEL)}</small>`;
}

// ---------- dropping pins ----------
function openDraft(p) {
  if (state.shot) return;
  if (draftMarker) draftMarker.remove();
  const opts = cats.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  draftMarker = L.marker(toLL(p.x, p.y), { icon: L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], popupAnchor: [0, -14], html: '<div class="waypoint"></div>' }) }).addTo(map)
    .bindPopup(`<form class="pop" id="draft"><h3>Waypoint set</h3><div class="meta">${esc(zoneAt(p) || 'Leonida')}<br>x ${p.x}, y ${p.y}</div>
      <label>What's here?<input name="title" maxlength="80" placeholder="Gold muscle car, armored truck, street race" required></label>
      <label>Category<select name="cat">${opts}</select></label>
      <label>Note<textarea name="note" maxlength="280" placeholder="Time of day, how often it shows up, what to look for"></textarea></label>
      <div class="row"><button class="btn primary" type="submit"><i class="bi bi-link-45deg"></i>Pin it and copy link</button>
      <button class="btn" type="button" data-act="save-draft"><i class="bi bi-bookmark"></i>Keep for me</button></div></form>`, { maxWidth: 300 })
    .on('popupclose', () => { draftMarker?.remove(); draftMarker = null; })
    .openPopup();
  draftMarker._g6 = p;
  // Focus the name box on desktop only: on phones it pops the keyboard (and iPhone zooms in on it).
  if (!matchMedia('(pointer: coarse)').matches) setTimeout(() => document.querySelector('#draft input')?.focus(), 50);
}

function readDraft() {
  const f = document.querySelector('#draft');
  const p = draftMarker._g6;
  return { x: p.x, y: p.y, title: f.title.value.trim() || 'Dropped pin', cat: f.cat.value, note: f.note.value.trim() };
}

function addPin(pin, { copyIt = false } = {}) {
  if (state.pins.length >= MAX_PINS) { toast(`A link holds ${MAX_PINS} pins at most`); return; }
  state.pins.push({ x: +pin.x, y: +pin.y, title: String(pin.title || 'Pin').slice(0, 80), cat: catById[pin.cat || pin.category] ? (pin.cat || pin.category) : 'other', note: String(pin.note || '').slice(0, 280) });
  renderChips(); renderMarkers(); renderList(); renderCaption(); writeHash();
  if (copyIt) copy(shareUrl());
}

function submitUrl(item) {
  // Pre-fills .github/ISSUE_TEMPLATE/location.yml; field ids match its ids.
  const qs = new URLSearchParams({ template: 'location.yml', title: `[Location] ${item.title || 'New pin'}`,
    name: item.title || '', category: catOf(item.category).name, coords: `${Math.round(item.x)},${Math.round(item.y)}`,
    note: item.note || '', link: shareUrl({ ...state, select: null, view: { x: item.x, y: item.y, z: focusZoom() }, pins: [{ x: item.x, y: item.y, title: item.title, cat: item.category, note: item.note }] }) });
  return `https://github.com/${REPO}/issues/new?${qs}`;
}

function goToLoc(id) {
  const l = locById.get(id); if (!l) return;
  state.select = id;
  map.closePopup();
  map.flyTo(toLL(l.x, l.y), Math.max(map.getZoom(), focusZoom()), { duration: 0.6 });
  map.once('moveend', () => { renderChips(); renderMarkers(); renderList(); const m = markers.get('loc:' + id); if (m) openPopupInPlace(m); });
}

// ---------- events ----------
function wire() {
  $('#share-view').onclick = () => { writeHash(); copy(shareUrl()); };
  $('#toggle-panel').onclick = () => { $('#panel').classList.toggle('is-hidden'); map.invalidateSize(); };
  if (matchMedia('(max-width: 760px)').matches) $('#panel').classList.add('is-hidden');
  $('#search').oninput = e => { state.q = e.target.value; renderList(); writeHashSoon(); };
  const setAll = on => { setCats(on ? cats.map(c => c.id) : []); renderChips(); renderMarkers(); renderList(); writeHash(); };
  $('#cats-all').onclick = () => setAll(true);
  $('#cats-none').onclick = () => setAll(false);
  $('#spoiler-pick').onclick = () => { $('#panel').classList.remove('is-hidden'); map.invalidateSize(); $('#chips .chip')?.focus(); };
  $('#spoiler-all').onclick = () => setAll(true);
  $('#make-guide').onclick = () => open(`${SITE}guide/?ids=${lastListIds.slice(0, 60).join(',')}${state.q ? '&title=' + encodeURIComponent(state.q) : ''}`, '_blank', 'noopener');
  $('#clear-link-pins').onclick = () => { state.pins = []; renderChips(); renderMarkers(); renderList(); writeHash(); };
  $('#chips').onclick = e => {
    const b = e.target.closest('.chip'); if (!b) return;
    const id = b.dataset.cat, on = new Set(onCats());
    if (e.shiftKey || e.altKey) { on.clear(); on.add(id); }
    else if (catPressed(id) === true) { on.delete(id); for (const t of [...on]) if (t.startsWith(id + '.')) on.delete(t); }
    else on.add(id);
    setCats([...on]);
    renderChips(); renderMarkers(); renderList(); writeHash();
  };
  $('#subchips').onclick = e => {
    const b = e.target.closest('.sub-chip'); if (!b) return;
    const { cat, sub } = b.dataset, tok = subToken(cat, sub), on = new Set(onCats());
    if (e.shiftKey || e.altKey) { on.delete(cat); for (const t of [...on]) if (t.startsWith(cat + '.')) on.delete(t); on.add(tok); }
    else {
      if (on.has(cat)) { on.delete(cat); for (const s of subsByCat[cat]) on.add(subToken(cat, s.id)); } // split "all stunts" into its parts
      on.has(tok) ? on.delete(tok) : on.add(tok);
    }
    setCats([...on]);
    renderChips(); renderMarkers(); renderList(); writeHash();
  };
  $('#chapters').onclick = e => {
    const b = e.target.closest('.ch-chip'); if (!b) return;
    const all = chFilters.map(f => f.id), id = b.dataset.ch, on = new Set(state.ch || all);
    if (e.shiftKey || e.altKey) { on.clear(); on.add(id); } else on.has(id) ? on.delete(id) : on.add(id);
    state.ch = on.size === all.length ? null : all.filter(f => on.has(f)); // all on: drop ch= from the link
    renderChips(); renderMarkers(); renderList(); writeHash();
  };
  $('#list').onclick = e => {
    const b = e.target.closest('button[data-kind]'); if (!b) return;
    const { kind, idx } = b.dataset, item = itemFor(kind, idx); if (!item) return;
    if (kind === 'loc') goToLoc(idx);
    else {
      map.flyTo(toLL(item.x, item.y), Math.max(map.getZoom(), focusZoom()), { duration: 0.6 });
      map.once('moveend', () => markers.get(kind + ':' + idx)?.openPopup());
    }
    if (matchMedia('(max-width: 760px)').matches) $('#panel').classList.add('is-hidden');
  };
  // A card image that fails to load becomes a link to where it came from.
  document.addEventListener('error', e => {
    const img = e.target;
    if (img.tagName !== 'IMG' || !img.closest('figure.media')) return;
    const a = document.createElement('a');
    a.className = 'media-missing'; a.target = '_blank'; a.rel = 'noopener noreferrer';
    a.href = safeUrl(img.dataset.source) || '#'; a.textContent = "Image didn't load. Open the source";
    img.replaceWith(a);
  }, true);
  document.addEventListener('click', e => { if (e.target.closest('[data-open-credits]')) { e.preventDefault(); $('#credits').showModal(); } });
  map.on('popupopen', e => fillPinPhotos(e.popup));
  dropBrokenPhotos(document);
  document.addEventListener('toggle', e => { if (e.target.matches?.('details.cust-type') && e.target.open) fillCustList(e.target); }, true);
  if (/(^|[#&])credits(&|$)/.test(location.hash)) $('#credits').showModal(); // other pages link "All sources and credits" here
  document.addEventListener('submit', e => {
    if (e.target.id !== 'draft') return;
    e.preventDefault();
    const pin = readDraft(); draftMarker.closePopup();
    addPin(pin, { copyIt: true });
    markers.get('pin:' + (state.pins.length - 1))?.openPopup();
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const { act, kind, idx } = b.dataset;
    if (act === 'goto') { shopVehicle = b.dataset.vehicle || null; goToLoc(b.dataset.id); return; }
    if (act === 'save-draft') { const p = readDraft(); mine.push({ x: p.x, y: p.y, title: p.title, category: p.cat, note: p.note }); saveMine(); draftMarker.closePopup(); renderChips(); renderMarkers(); renderList(); toast('Kept in this browser'); return; }
    const item = itemFor(kind, idx);
    if (act === 'copy' && item) {
      // Places from the data travel by their stable id (p=...); everything else carries its own coordinates.
      const st = kind === 'loc' ? { ...state, select: idx, view: { x: item.x, y: item.y, z: map.getZoom() } }
        : kind === 'pin' ? { ...state, view: { x: item.x, y: item.y, z: map.getZoom() } }
        : { ...state, select: null, view: { x: item.x, y: item.y, z: map.getZoom() }, pins: [...state.pins, { x: item.x, y: item.y, title: item.title, cat: item.category, note: item.note }] };
      copy(shareUrl(st));
    }
    if (act === 'submit' && item) window.open(submitUrl(item), '_blank', 'noopener');
    if (act === 'keep') { const p = state.pins[+idx]; mine.push({ x: p.x, y: p.y, title: p.title, category: p.cat, note: p.note }); saveMine(); renderChips(); renderMarkers(); renderList(); toast('Kept in this browser'); }
    if (act === 'forget') { mine.splice(+idx, 1); saveMine(); map.closePopup(); renderChips(); renderMarkers(); renderList(); }
  });
  // Prompt-bar keys. Ignored while typing.
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === 'c') $('#share-view').click();
    else if (k === 'l') $('#toggle-panel').click();
    else if (k === 'i') $('#credits').open ? $('#credits').close() : $('#credits').showModal();
    else if (k === '+' || k === '=') map.zoomIn();
    else if (k === '-') map.zoomOut();
    else if (k === 'd') demo ? endDemo('restore') : startDemo();
    else if (k === 'escape') demo ? endDemo('restore') : map.closePopup();
  });
  // Someone (or an agent) edited the hash: follow it.
  addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h !== lastHash) applyState(parseState(h), { fly: false }); });
}

// ---------- quick demo ----------
// A short guided tour: #demo in a link, the D key, the spoiler note or LeonidaMap.demo().
// Stop, Esc or the end put the map back as it was; touching the map ends it and leaves you there.
let demo = null;
// Each stop's timer starts once the map has settled, so a slow tile load doesn't eat the reading time.
const sleep = (ms, tok) => new Promise(res => { tok.wake = res; idle().then(() => setTimeout(res, ms)); });
const redraw = () => { renderChips(); renderMarkers(); renderList(); };
const DEMO_STEPS = [
  { text: '<b>Leonida Field Map</b>A fan-made GTA VI map. It opens spoiler-free: nothing shows until you choose.',
    run: () => { map.closePopup(); state.select = null; state.pins = []; setCats([]); redraw(); map.flyToBounds(gameBounds, { duration: 1 }); } },
  { text: '<b>Pick what to see</b>Turn on a category in the legend. Here: standout vehicles.',
    run: () => { setCats(['vehicles']); redraw(); } },
  { text: '<b>Every place has a card</b>The car\'s menu picture, its ratings and where each fact came from.',
    run: () => goToLoc('game:standout-vehicles-201c05fb') },
  { text: '<b>Mod shops</b>Upgrades and prices players have seen there, each linked to its source.',
    run: () => { setCats(['vehicles', 'shops']); goToLoc('game:mod-shops-8012a216'); } },
  { text: '<b>Wildlife</b>Rare animals, with where to look for them.',
    run: () => goToLoc('gta6help:unique-swamp-alligator') },
  { text: '<b>Styles</b>Salons, tattoo parlors and clothes shops list what they sell. Styles has all of it, for Jason or Lucia.', link: ['customize/', 'Open Styles'],
    run: () => goToLoc('game:barbers-661b54a9') },
  { text: '<b>Lists</b>Every place on the map as plain lists, from cards and watches to stunts. Each one opens its pin.', link: ['browse/', 'Open Lists'], panel: true,
    run: () => { map.closePopup(); state.select = null; setCats(['collectibles']); redraw(); map.flyToBounds(gameBounds, { duration: 1 }); } },
  { text: '<b>Guides</b>Step-by-step help with free cars, collectibles and 100%, with checklists you can tick off.', link: ['guides/', 'Open Guides'], panel: true },
  { text: '<b>Share a find</b>Double-click or double-tap where you found something, name it, and the link copies itself. Whoever opens it lands on your pin.',
    run: () => { map.closePopup(); state.select = null; setCats([]); state.pins = [{ x: -6500, y: 4290, title: 'Mud Crasher Rancher', cat: 'vehicles', note: 'A dropped pin: garage on the north waterfront of Port Gellhorn.' }]; redraw();
      map.flyTo(toLL(-6500, 4290), 4, { duration: 1 }); map.once('moveend', () => markers.get('pin:0')?.openPopup()); } },
  { text: '<b>Your turn</b>Choose categories, search for one thing, or press C to copy a link to what you see.', last: true },
];

async function startDemo() {
  if (demo || state.shot) return;
  const tok = demo = { saved: JSON.parse(JSON.stringify({ ...state, view: currentView() })), step: 0, stop: null, panelHidden: $('#panel').classList.contains('is-hidden') };
  $('#spoiler-note').hidden = true;
  const box = $('#demo'); box.hidden = false;
  const narrow = matchMedia('(max-width: 760px)').matches;
  for (; tok.step < DEMO_STEPS.length && !tok.stop; tok.step++) {
    const st = DEMO_STEPS[tok.step];
    box.querySelector('.demo-text').innerHTML = st.text;
    box.querySelector('.demo-count').textContent = `${tok.step + 1} / ${DEMO_STEPS.length}`;
    box.querySelector('[data-demo=next]').textContent = st.last ? 'Done' : 'Next';
    // Stops about another section offer its link and light up its button in the legend. Phones only show the legend for those.
    const go = box.querySelector('[data-demo=open]'); go.hidden = !st.link;
    if (st.link) { go.href = st.link[0]; go.textContent = st.link[1]; }
    for (const a of document.querySelectorAll('.sections a')) a.classList.toggle('is-lit', a.getAttribute('href') === st.link?.[0]);
    if (st.panel) $('#panel').scrollTop = 0;
    $('#panel').classList.toggle('is-hidden', narrow ? !st.panel : tok.panelHidden && !st.panel);
    st.run?.();
    await sleep(st.last ? 60000 : st.link ? 9000 : 6500, tok);
  }
  endDemo(tok.stop === 'stay' ? 'stay' : 'restore');
}
function endDemo(how) {
  const tok = demo; if (!tok) return;
  tok.stop = how; tok.wake?.();
  demo = null; $('#demo').hidden = true;
  $('#panel').classList.toggle('is-hidden', tok.panelHidden);
  document.querySelector('.sections .is-lit')?.classList.remove('is-lit');
  if (how === 'restore') { map.closePopup(); applyState(tok.saved); }
  else { renderSpoilerNote(); writeHash(); }
}
function wireDemo() {
  $('#demo').onclick = e => {
    const a = e.target.closest('[data-demo]')?.dataset.demo; if (!a || a === 'open' || !demo) return; // 'open' is a plain link
    if (a === 'next') { if (demo.step >= DEMO_STEPS.length - 1) endDemo('restore'); else demo.wake?.(); }
    else endDemo('restore');
  };
  // Grabbing the map during the tour hands it back to you where you are.
  for (const ev of ['pointerdown', 'wheel']) map.getContainer().addEventListener(ev, e => { if (demo && !e.target.closest('.leaflet-popup')) endDemo('stay'); }, { passive: true });
  $('#spoiler-tour').onclick = startDemo;
  $('#demo-btn').onclick = startDemo;
}

// ---------- public API for agents (documented in llms.txt) ----------
function idle() {
  // Resolves once the view has settled and the visible tiles have loaded.
  // Polls instead of waiting on events, which may already have fired; gives up after 10 s.
  // Then waits out Leaflet's tile and popup fades so a screenshot isn't half-faded.
  const start = performance.now();
  return new Promise(done => {
    const res = () => setTimeout(done, 300);
    let still = 0;
    const tick = () => {
      const moving = map._animatingZoom || map._panAnim?._inProgress || map._flyToFrame;
      still = !moving && !baseLayer.isLoading() ? still + 1 : 0;
      if (still >= 3 || performance.now() - start > 10000) res(); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

function exposeApi() {
  const view = st => { applyState(st); return idle(); };
  const urlForLoc = l => shareUrl({ view: { x: l.x, y: l.y, z: focusZoom() }, select: l.id, pins: [], cats: null, q: '', shot: false });
  const pub = l => ({ id: l.id, title: l.title, category: l.category, kind: l.subName, x: l.x, y: l.y, region: l.region, verification: l.verification, source: l.source, url: urlForLoc(l), chapter: chapterKey(l), availability: l.avail || null });
  window.LeonidaMap = {
    version: 2, ready,
    locations: () => locations.map(pub),
    location: id => {
      const l = locById.get(id); if (!l) return null;
      const vid = veh?.vehiclePins?.[id]?.vehicleId, aid = media?.animalPins?.[id];
      return { ...pub(l), vehicle: veh?.vehiclePins?.[id] || null, shop: veh?.shops?.[id] || null,
        images: { vehicle: vid ? media?.vehicles?.[vid] || null : null, vehicleViews: vid ? gameplay?.vehicleSpawns?.[vid] || [] : [],
          animal: aid ? media?.animals?.[aid] || null : null, sightings: aid ? gameplay?.animalSightings?.[aid] || [] : [],
          photo: media?.pinPhotos?.[id] || null, approaches: gameplay?.approaches?.[id] || [] } };
    },
    categories: () => cats.map(c => ({ id: c.id, name: c.name, count: catCounts[c.id] || 0, ...(subsByCat[c.id] ? { parts: subsByCat[c.id].map(s => ({ id: subToken(c.id, s.id), name: s.name, count: s.count })) } : {}) })),
    regions: () => [], // hand-placed district labels were retired with the stand-in map
    search: text => searchLocations(locations, text).map(pub),
    getState: () => { writeHash(); return JSON.parse(JSON.stringify(state)); },
    shareUrl: () => { writeHash(); return shareUrl(); },
    urlFor: st => SITE + '#' + buildState({ view: null, select: null, pins: [], cats: null, ch: null, q: '', shot: false, ...st }),
    goTo: (x, y, z = focusZoom()) => view({ ...state, view: { x, y, z } }),
    select: (id, z = focusZoom()) => { const l = locById.get(id); if (!l) throw new Error('Unknown location id: ' + id); return view({ ...state, select: id, view: { x: l.x, y: l.y, z } }); },
    addPin: pin => { addPin(pin); return idle(); },
    clearPins: () => view({ ...state, pins: [] }),
    chapters: () => chFilters.map(f => ({ ...f, count: chCounts[f.id] || 0 })),
    setChapters: ids => view({ ...state, ch: ids && ids.length ? ids : null }), // null: every chapter, Unknown included
    setCategories: ids => view({ ...state, cats: ids && ids.length ? ids : null }), // [] or null: spoiler-free; ['all']: everything
    demo: () => startDemo(),
    setShot: on => view({ ...state, shot: !!on }),
    setState: st => view(parseState(typeof st === 'string' ? st : buildState(st))),
    idle,
  };
}

async function main() {
  const wantDemo = /(^|[#&])demo(=1)?(&|$)/.test(location.hash); // read before the view rewrites the hash
  let curated;
  [cfg, cats, curated] = await Promise.all([loadJson('data/map.json'), loadJson('data/categories.json'), loadJson('data/locations.json')]);
  const optional = path => (path ? loadJson(path).catch(e => { console.warn(e); return null; }) : null);
  // The image indexes download alongside the pins; a link that opens a card needs them at once.
  let cp;
  [pinData, veh, media, gameplay, avail, cp] = await Promise.all([loadJson(cfg.pins), optional(cfg.vehicles), optional(cfg.media), optional(cfg.gameplay), optional(cfg.availability), optional(cfg.customizationPins)]);
  custPins = cp?.pins || {};
  catById = Object.fromEntries(cats.map(c => [c.id, c]));
  buildLocations(curated);
  mine = loadMine();
  // Pins kept on the old illustrated map are in its pixel grid, not game metres: list them, don't draw them.
  const legacy = loadMine(OLD_MINE_KEY);
  if (legacy.length) {
    $('#legacy-note').hidden = false;
    $('#legacy-note').textContent = `${legacy.length} pin${legacy.length === 1 ? '' : 's'} you kept on the old stand-in map need placing again: ${legacy.map(p => p.title || 'Dropped pin').join(', ')}.`;
  }
  buildMap(); wire(); wireDemo(); exposeApi();
  applyState(parseState(location.hash || location.search));
  await idle();
  document.documentElement.dataset.ready = '1'; // lets screenshot tools wait on a selector
  readyResolve(window.LeonidaMap);
  if (wantDemo) startDemo();
}
main().catch(err => { console.error(err); document.body.insertAdjacentHTML('beforeend', `<p class="toast show">Map failed to load: ${esc(err.message)}</p>`); });
