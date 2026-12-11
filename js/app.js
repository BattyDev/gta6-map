// Leonida Field Map. Leaflet on GTADB's Yanis v18 tiles; every coordinate in the
// app, its links and its data is GTA VI game-world metres, x east and y north.
// Leaflet takes [lat, lng], so toLL/fromLL pass [y, x].
import { parseState, buildState, searchLocations, MAX_PINS } from './state.js';
import { gameBounds, makeLeonidaCRS, makeLeonidaTileLayer, oceanColor } from './leonida-basemap.mjs';

const REPO = 'BattyDev/gta6-map';
// Links point at wherever the page is served (battydev.com in production,
// localhost while testing, a fork's own Pages site).
const SITE = location.protocol.startsWith('http') ? location.origin + location.pathname : 'https://battydev.com/gta6-map/';
const SITE_LABEL = SITE.replace(/^https?:\/\//, '').replace(/\/(index\.html)?$/, '');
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
let cfg, cats, catById, veh = null, pinData, locations = [], locById = new Map(), catCounts = {}, mine = [];
let state = parseState('');
let map, baseLayer, markerLayer, dotRenderer, draftMarker = null, markerMode = null;
const markers = new Map(); // key -> marker; keys are 'loc:<id>', 'pin:<i>', 'mine:<i>'
let lastHash = null;

async function loadJson(path) { const r = await fetch(path, { cache: 'no-cache' }); if (!r.ok) throw new Error(path + ' ' + r.status); return r.json(); }

function loadMine(key = MINE_KEY) { try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; } }
function saveMine() { try { localStorage.setItem(MINE_KEY, JSON.stringify(mine)); } catch { /* private mode */ } }

function catOf(id) { return catById[id] || catById.other; }
function catVisible(id) { return !state.cats || state.cats.includes(id) || (!catById[id] && state.cats.includes('other')); }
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
  const sub = Object.fromEntries(pinData.categories.map(c => [c.id, c]));
  const chipFor = {};
  for (const c of pinData.categories) chipFor[c.id] = (cats.find(k => k.from?.includes(c.id)) || cats.find(k => k.fromGroups?.includes(c.group)) || catById.other).id;
  const zone = p => p.near || (p.area || '').split(', ').slice(-2).join(', ');
  const fromExport = pinData.pins.map(p => ({
    id: p.id, title: p.name, category: chipFor[p.category] || 'other', sub: p.category, subName: sub[p.category]?.name || p.category,
    x: p.x, y: p.y, region: p.area || p.near || '', zone: zone(p), tags: [sub[p.category]?.name, p.near].filter(Boolean),
    source: p.mapUrl, origin: p.source, verification: p.verification, lastChecked: p.lastChecked,
  }));
  locations = [...curated.map(l => ({ ...l, zone: l.region || '' })), ...fromExport];
  locById = new Map(locations.map(l => [l.id, l]));
  catCounts = {};
  for (const l of locations) { const k = catById[l.category] ? l.category : 'other'; catCounts[k] = (catCounts[k] || 0) + 1; }
}

// ---------- URL state ----------
function currentView() { const c = fromLL(map.getCenter()); return { x: c.x, y: c.y, z: map.getZoom() }; }
function shareUrl(st = state) { return SITE + '#' + buildState(st); }
function writeHash() {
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
    wheelPxPerZoomLevel: 90, attributionControl: true, maxBounds: bounds.pad(0.25), maxBoundsViscosity: 0.8,
  });
  map.getContainer().style.backgroundColor = oceanColor;
  map.attributionControl.setPrefix(false).addAttribution('Fan-made, unofficial. <a href="https://github.com/' + REPO + '">Source on GitHub</a>');
  // Pin and vehicle data credits, from the export's own source list.
  const credits = (pinData.sources || []).map(s => link(s.url, s.name) + (s.licence === 'CC BY 4.0' ? ' (CC BY 4.0)' : '')).filter(Boolean);
  if (credits.length) map.attributionControl.addAttribution('Pins: ' + credits.join(', '));
  if (veh?.sources?.vehicleMenu) map.attributionControl.addAttribution('Vehicles: ' + link(veh.sources.vehicleMenu, 'Leonidapedia'));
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
  map.on('click', e => openDraft(fromLL(e.latlng)));
  map.on('contextmenu', e => openDraft(fromLL(e.latlng))); // long-press on touch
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
const VERIFY = {
  game_files: ['Game files', 'tag-verified', 'Position from the game files, through GTAVIMap.'],
  external_dataset: ['GTADB', 'tag-ext', 'Position from the gtadb.org landmarks dataset.'],
  screenshot_derived: ['Approximate', 'tag-approx', 'Placed from an in-game map screenshot. Accurate to about a city block.'],
  description_derived: ['Neighbourhood estimate', 'tag-approx', 'Placed from a written description. Only the neighbourhood is reliable.'],
};
const RATINGS = [['speed', 'Speed'], ['acceleration', 'Acceleration'], ['asphaltHandling', 'Handling'], ['offRoadHandling', 'Off-road'], ['strength', 'Strength']];
const vehicleName = id => veh?.vehicles?.[id]?.name || id;
let shopVehicle = null; // set when a vehicle card opens its mod shop: that shop's card leads with this car's upgrades

function statBars(r) {
  const scale = veh.ratingsScale || 10;
  return '<div class="stats">' + RATINGS.filter(([k]) => Number.isFinite(r[k])).map(([k, n]) =>
    `<div class="stat"><span>${n}</span><i style="--v:${Math.max(0, Math.min(100, r[k] / scale * 100)).toFixed(0)}%"></i><b>${r[k].toFixed(1)}</b></div>`).join('') + '</div>';
}

function vehicleCard(id) {
  const vp = veh?.vehiclePins?.[id]; if (!vp) return '';
  const v = vp.vehicleId && veh.vehicles?.[vp.vehicleId];
  const out = ['<div class="card">'];
  if (v) {
    out.push(`<h4>${esc(v.name)}${v.class ? `<small>${esc(v.class)}</small>` : ''}</h4>`);
    if (v.ratings) {
      const base = v.baseVehicleId && veh.vehicles[v.baseVehicleId];
      out.push(`<div class="scope">${vp.statScope === 'standout_preset' ? 'Menu ratings for this exact car' : `Menu ratings for the base ${esc(base?.name || 'model')}, for reference`}</div>`, statBars(v.ratings));
    }
  }
  if (vp.appearance) out.push(`<p>${esc(vp.appearance)}</p>`);
  if (vp.locationDetail) out.push(`<p>Found at ${esc(vp.locationDetail)}.</p>`);
  if (vp.unlock) out.push(`<p>Unlock: ${esc(vp.unlock)}</p>`);
  if (Number.isFinite(vp.registrationPrice)) out.push(`<p>Registration ${money(vp.registrationPrice)}</p>`);
  // Willie's Mystery Paint Job previews exist per base model; the exact standout's eligibility can differ.
  const w = veh.williesCreations, baseId = v?.baseVehicleId || vp.vehicleId;
  const pv = (w?.previews || []).filter(p => p.vehicleId === baseId && safeUrl(p.mediaUrl));
  if (pv.length) {
    const wshop = locById.get(w.shopPinId);
    out.push(`<p class="links">${esc(w.name || "Willie's paint")}: ${pv.map(p => link(p.mediaUrl, 'example on a base ' + vehicleName(p.vehicleId))).join(' ')}
      ${wshop ? `<button type="button" class="textlink" data-act="goto" data-id="${esc(wshop.id)}">${esc(wshop.title)}</button>` : ''}
      <small>A base-model example; this exact car may not be eligible.</small></p>`);
  }
  const links = [link(vp.mediaUrl, 'Photos'), link(vp.sourceUrl, 'Vehicle source')].filter(Boolean);
  const shop = vp.dedicatedShopPinId && locById.get(vp.dedicatedShopPinId);
  if (shop) links.unshift(`<button type="button" class="textlink" data-act="goto" data-id="${esc(shop.id)}" data-vehicle="${esc(vp.vehicleId || '')}">Its mod shop: ${esc(shop.title)}</button>`);
  if (links.length) out.push(`<p class="links">${links.join(' ')}</p>`);
  out.push('</div>');
  return out.join('');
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
      out.push(`<li><b>${esc(o.name)}</b> on the ${esc(vehicleName(o.vehicleId))}${price ? ', ' + price : ''}${delta ? `<br><small>${esc(delta)}${o.menu ? ', ' + esc(o.menu) : ''}</small>` : ''} ${link(o.videoUrl, 'Video')}</li>`);
    }
    out.push('</ul>');
  }
  const w = veh.williesCreations;
  if (w && w.shopPinId === id) {
    out.push(`<p><b>${esc(w.name)}</b>${w.menu ? ` in ${esc(w.menu)}` : ''}${Number.isFinite(w.listedPrice) ? `, ${money(w.listedPrice)} before discounts` : ''}, Ultimate Edition. ${w.revealedAfterPurchase ? 'The paint is revealed after you buy it.' : ''} ${link(w.showcaseUrl, 'Showcase')}</p>`);
    const pv = (w.previews || []).map(p => link(p.mediaUrl, vehicleName(p.vehicleId))).filter(Boolean);
    if (pv.length) out.push(`<p class="links">Base-model examples: ${pv.join(' ')}</p>`);
  }
  if (safeUrl(s.partsFinderUrl)) out.push(`<p class="links">${link(s.partsFinderUrl, 'Parts finder')}</p>`);
  out.push('</div>');
  return out.join('');
}

function popupHtml(item, kind, idx) {
  const c = catOf(item.category);
  const meta = esc((item.subName || c.name) + (item.region ? ' in ' + item.region : '')) + `<br>x ${Math.round(item.x)}, y ${Math.round(item.y)}`;
  const v = kind === 'loc' && VERIFY[item.verification];
  const badge = kind === 'loc' ? (v ? `<span class="tag ${v[1]}" title="${esc(v[2])}">${esc(v[0])}</span>` : item.verified ? '<span class="tag tag-verified">Verified</span>' : '')
    : kind === 'pin' ? '<span class="tag tag-link">Shared</span>' : '<span class="tag tag-mine">My pin</span>';
  const cards = kind === 'loc' ? vehicleCard(item.id) + shopCard(item.id) : '';
  const src = item.source ? `<p class="links">${link(item.source, item.origin ? 'Open the source pin' : 'Where this came from')}${item.lastChecked ? ` <small>Source checked ${esc(item.lastChecked)}</small>` : ''}${v && v[1] === 'tag-approx' ? ` <small>${esc(v[2])}</small>` : ''}</p>` : '';
  return `<div class="pop"><h3>${esc(item.title || 'Dropped pin')}${badge}</h3><div class="meta">${meta}</div>
    ${item.note ? `<p>${esc(item.note)}</p>` : ''}${cards}${src}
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
  for (const l of locations) if (catVisible(l.category) && b.contains(toLL(l.x, l.y))) { want.set('loc:' + l.id, ['loc', l, l.id]); locCount++; }
  mine.forEach((p, i) => catVisible(p.category) && want.set('mine:' + i, ['mine', p, i]));
  state.pins.forEach((p, i) => catVisible(p.cat) && want.set('pin:' + i, ['pin', { ...p, category: p.cat }, i]));
  return { want, locCount };
}

function makeMarker(kind, item, idx, mode) {
  const c = catOf(item.category);
  const sel = kind === 'loc' && state.select === idx;
  const m = kind === 'loc' && mode !== 'blip' && !sel
    ? L.circleMarker(toLL(item.x, item.y), { renderer: dotRenderer, radius: mode === 'dot-far' ? 2.75 : 4.5, color: '#08060a', weight: 1, opacity: 0.8, fillColor: c.color, fillOpacity: 0.95 })
    : L.marker(toLL(item.x, item.y), { icon: pinIcon(item.category, (kind === 'pin' ? 'link-pin' : '') + (sel ? ' is-selected' : '')), title: item.title || 'Pin', riseOnHover: true, zIndexOffset: sel ? 1000 : kind === 'loc' ? 0 : 500 });
  m.bindPopup(() => popupHtml(item, kind, idx), { maxWidth: 320, maxHeight: 440 }).addTo(markerLayer);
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
  o.maxHeight = Math.max(160, Math.min(440, map.latLngToContainerPoint(m.getLatLng()).y - 150));
  o.autoPan = autoPan; m.openPopup(); o.autoPan = true;
}
const renderMarkers = () => syncMarkers(true);

// ---------- panel ----------
function renderChips() {
  const n = { ...catCounts };
  for (const l of [...mine, ...state.pins.map(p => ({ category: p.cat }))]) { const k = catById[l.category] ? l.category : 'other'; n[k] = (n[k] || 0) + 1; }
  $('#chips').innerHTML = cats.map(c => `<button type="button" class="chip" data-cat="${c.id}" aria-pressed="${catVisible(c.id)}" >${blipHtml(c)}<span class="n">${esc(c.name)}</span> <small>${(n[c.id] || 0).toLocaleString('en-US')}</small></button>`).join('');
}

// With a search: matches anywhere on the map, title hits first. Without: what is in view, nearest the centre first.
function renderList() {
  const rows = [];
  const push = (item, kind, idx, label) => rows.push({ item, kind, idx, label });
  const q = state.q.toLowerCase();
  state.pins.forEach((p, i) => push({ ...p, category: p.cat }, 'pin', i, 'Shared with you'));
  mine.forEach((p, i) => push(p, 'mine', i, 'My pin'));
  let locs;
  if (q) locs = searchLocations(locations, state.q);
  else {
    const b = map.getBounds(), c = fromLL(map.getCenter());
    locs = locations.filter(l => catVisible(l.category) && b.contains(toLL(l.x, l.y)))
      .sort((a, z) => ((a.x - c.x) ** 2 + (a.y - c.y) ** 2) - ((z.x - c.x) ** 2 + (z.y - c.y) ** 2));
  }
  locs.forEach(l => push(l, 'loc', l.id, l.zone || ''));
  const shown = rows.filter(r => catVisible(r.item.category) && (r.kind === 'loc' || !q || [r.item.title, r.item.note].join(' ').toLowerCase().includes(q)));
  $('#list-count').textContent = `${shown.length.toLocaleString('en-US')} place${shown.length === 1 ? '' : 's'}${q ? '' : ' in view'}`;
  $('#clear-link-pins').hidden = !state.pins.length;
  const more = shown.length > LIST_LIMIT ? `<li class="empty">Showing the first ${LIST_LIMIT}. ${q ? 'Add a word or turn off categories to narrow it.' : 'Zoom in, search or turn off categories to narrow it.'}</li>` : '';
  $('#list').innerHTML = shown.length ? shown.slice(0, LIST_LIMIT).map(r => {
    const c = catOf(r.item.category);
    const sel = r.kind === 'loc' && state.select === r.idx ? ' is-selected' : '';
    const kind = (r.item.subName || c.name).toLowerCase();
    return `<li><button type="button" class="${sel}" data-kind="${r.kind}" data-idx="${esc(r.idx)}" >${blipHtml(c, r.kind === 'pin' ? 'link-pin' : '')}
      <span><b>${esc(r.item.title || 'Dropped pin')}</b><small>${esc(r.label ? r.label + ', ' + kind : kind)}</small></span></button></li>`;
  }).join('') + more : `<li class="empty">${q ? 'Nothing matches.' : 'Nothing logged in view. Click where you found something to set a waypoint, then send the link or submit it.'}</li>`;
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
  setTimeout(() => document.querySelector('#draft input')?.focus(), 50);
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
  if (!catVisible(l.category)) state.cats = [...state.cats, l.category];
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
  $('#clear-link-pins').onclick = () => { state.pins = []; renderChips(); renderMarkers(); renderList(); writeHash(); };
  $('#chips').onclick = e => {
    const b = e.target.closest('.chip'); if (!b) return;
    const id = b.dataset.cat, on = new Set(state.cats || cats.map(c => c.id));
    if (e.shiftKey || e.altKey) { on.clear(); on.add(id); } else on.has(id) ? on.delete(id) : on.add(id);
    state.cats = on.size === cats.length ? null : [...on];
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
    else if (k === '+' || k === '=') map.zoomIn();
    else if (k === '-') map.zoomOut();
    else if (k === 'escape') map.closePopup();
  });
  // Someone (or an agent) edited the hash: follow it.
  addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h !== lastHash) applyState(parseState(h), { fly: false }); });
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
  const pub = l => ({ id: l.id, title: l.title, category: l.category, kind: l.subName, x: l.x, y: l.y, region: l.region, verification: l.verification, source: l.source, url: urlForLoc(l) });
  window.LeonidaMap = {
    version: 2, ready,
    locations: () => locations.map(pub),
    location: id => { const l = locById.get(id); return l ? { ...pub(l), vehicle: veh?.vehiclePins?.[id] || null, shop: veh?.shops?.[id] || null } : null; },
    categories: () => cats.map(c => ({ id: c.id, name: c.name, count: catCounts[c.id] || 0 })),
    regions: () => [], // hand-placed district labels were retired with the stand-in map
    search: text => searchLocations(locations, text).map(pub),
    getState: () => { writeHash(); return JSON.parse(JSON.stringify(state)); },
    shareUrl: () => { writeHash(); return shareUrl(); },
    urlFor: st => SITE + '#' + buildState({ view: null, select: null, pins: [], cats: null, q: '', shot: false, ...st }),
    goTo: (x, y, z = focusZoom()) => view({ ...state, view: { x, y, z } }),
    select: (id, z = focusZoom()) => { const l = locById.get(id); if (!l) throw new Error('Unknown location id: ' + id); return view({ ...state, select: id, view: { x: l.x, y: l.y, z } }); },
    addPin: pin => { addPin(pin); return idle(); },
    clearPins: () => view({ ...state, pins: [] }),
    setCategories: ids => view({ ...state, cats: ids && ids.length ? ids : null }),
    setShot: on => view({ ...state, shot: !!on }),
    setState: st => view(parseState(typeof st === 'string' ? st : buildState(st))),
    idle,
  };
}

async function main() {
  let curated;
  [cfg, cats, curated] = await Promise.all([loadJson('data/map.json'), loadJson('data/categories.json'), loadJson('data/locations.json')]);
  [pinData, veh] = await Promise.all([loadJson(cfg.pins), cfg.vehicles ? loadJson(cfg.vehicles).catch(e => { console.warn(e); return null; }) : null]);
  catById = Object.fromEntries(cats.map(c => [c.id, c]));
  buildLocations(curated);
  mine = loadMine();
  // Pins kept on the old illustrated map are in its pixel grid, not game metres: list them, don't draw them.
  const legacy = loadMine(OLD_MINE_KEY);
  if (legacy.length) {
    $('#legacy-note').hidden = false;
    $('#legacy-note').textContent = `${legacy.length} pin${legacy.length === 1 ? '' : 's'} you kept on the old stand-in map need placing again: ${legacy.map(p => p.title || 'Dropped pin').join(', ')}.`;
  }
  buildMap(); wire(); exposeApi();
  applyState(parseState(location.hash || location.search));
  await idle();
  document.documentElement.dataset.ready = '1'; // lets screenshot tools wait on a selector
  readyResolve(window.LeonidaMap);
}
main().catch(err => { console.error(err); document.body.insertAdjacentHTML('beforeend', `<p class="toast show">Map failed to load: ${esc(err.message)}</p>`); });
