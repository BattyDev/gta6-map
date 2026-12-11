// Leonida Field Map. Leaflet in CRS.Simple: one map unit is one pixel of the
// base image at zoom 0. Map units are x right / y down; Leaflet wants [lat, lng]
// with lat up, so toLL/fromLL flip y.
import { parseState, buildState, searchLocations, MAX_PINS } from './state.js';

const REPO = 'BattyDev/gta6-map';
// Links point at wherever the page is served (battydev.com in production,
// localhost while testing, a fork's own Pages site).
const SITE = location.protocol.startsWith('http') ? location.origin + location.pathname : 'https://battydev.com/gta6-map/';
const SITE_LABEL = SITE.replace(/^https?:\/\//, '').replace(/\/(index\.html)?$/, '');
const MINE_KEY = 'g6map.mine.v1';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toLL = (x, y) => L.latLng(-y, x);
const fromLL = ll => ({ x: Math.round(ll.lng), y: Math.round(-ll.lat) });

let readyResolve; const ready = new Promise(r => (readyResolve = r));
let cfg, cats, catById, locations = [], mine = [];
let state = parseState('');
let map, baseLayer, markerLayer, regionLayer, draftMarker = null;
const markers = new Map(); // key -> marker; keys are 'loc:<id>', 'pin:<i>', 'mine:<i>'
let lastHash = null;

async function loadJson(path) { const r = await fetch(path, { cache: 'no-cache' }); if (!r.ok) throw new Error(path + ' ' + r.status); return r.json(); }

function loadMine() { try { return JSON.parse(localStorage.getItem(MINE_KEY)) || []; } catch { return []; } }
function saveMine() { try { localStorage.setItem(MINE_KEY, JSON.stringify(mine)); } catch { /* private mode */ } }

function catOf(id) { return catById[id] || catById.other; }
function catVisible(id) { return !state.cats || state.cats.includes(id) || (!catById[id] && state.cats.includes('other')); }

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 1800); }
async function copy(text, msg = 'Link copied') {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch { prompt('Copy this link:', text); }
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
  renderChips(); renderMarkers(); renderList(); renderCaption();
  map.invalidateSize();

  const sel = state.select && locations.find(l => l.id === state.select);
  let target = null;
  if (state.view) target = { ll: toLL(state.view.x, state.view.y), z: state.view.z ?? Math.max(map.getZoom(), 0) };
  else if (sel) target = { ll: toLL(sel.x, sel.y), z: 0 };
  else if (state.pins.length === 1) target = { ll: toLL(state.pins[0].x, state.pins[0].y), z: 0 };
  if (target) map[fly ? 'flyTo' : 'setView'](target.ll, target.z, { animate: fly });
  else if (state.pins.length > 1) map.fitBounds(L.latLngBounds(state.pins.map(p => toLL(p.x, p.y))).pad(0.3), { maxZoom: 0 });
  else map.fitBounds(baseBounds());

  // Open the popup of whatever the link is about (not in shot mode: the caption covers it).
  // autoPan is off so the popup never moves the view away from what the link says.
  const key = sel ? 'loc:' + sel.id : state.pins.length === 1 ? 'pin:0' : null;
  const m = key && markers.get(key);
  // On phones the view can't match the sender's screen anyway, so let the popup pan into view there.
  const narrow = matchMedia('(max-width: 760px)').matches;
  if (m && !state.shot && map.getBounds().contains(m.getLatLng())) { m.getPopup().options.autoPan = narrow; m.openPopup(); m.getPopup().options.autoPan = true; }
  writeHash();
}

// ---------- map ----------
function baseBounds() { return L.latLngBounds(toLL(0, cfg.height), toLL(cfg.width, 0)); }

function buildMap() {
  map = L.map('map', {
    crs: L.CRS.Simple, minZoom: cfg.minZoom ?? -4, maxZoom: cfg.maxZoom ?? 2, zoomSnap: 0.25, zoomDelta: 0.5,
    wheelPxPerZoomLevel: 90, attributionControl: true, maxBounds: baseBounds().pad(0.25), maxBoundsViscosity: 0.8,
  });
  map.attributionControl.setPrefix(false).addAttribution('Unofficial fan map · <a href="https://github.com/' + REPO + '">source</a>');
  if (cfg.tiles) baseLayer = L.tileLayer(cfg.tiles, { bounds: baseBounds(), noWrap: true, minZoom: map.getMinZoom(), maxZoom: map.getMaxZoom(), maxNativeZoom: cfg.maxNativeZoom ?? 0 });
  else baseLayer = L.imageOverlay(cfg.image, baseBounds(), { alt: cfg.title + ' map' });
  baseLayer.addTo(map);
  regionLayer = L.layerGroup().addTo(map);
  markerLayer = L.layerGroup().addTo(map);
  for (const r of cfg.regions || []) {
    L.marker(toLL(r.x, r.y), { interactive: false, keyboard: false,
      icon: L.divIcon({ className: 'region-label', html: `<span>${esc(r.name)}${r.approx ? ' <em>~</em>' : ''}</span>`, iconSize: [0, 0] }) }).addTo(regionLayer);
  }
  map.fitBounds(baseBounds());
  map.on('moveend', writeHashSoon);
  map.on('mousemove', e => { const p = fromLL(e.latlng); $('#coords').textContent = `x ${p.x}, y ${p.y}`; });
  map.on('click', e => openDraft(fromLL(e.latlng)));
  map.on('contextmenu', e => openDraft(fromLL(e.latlng))); // long-press on touch
}

function pinIcon(cat, extra = '') {
  const c = catOf(cat);
  return L.divIcon({ className: '', iconSize: [30, 30], iconAnchor: [15, 30], popupAnchor: [0, -28],
    html: `<div class="pin ${extra}" style="--c:${c.color}"><i class="bi ${c.icon}"></i></div>` });
}

function popupHtml(item, kind, idx) {
  const c = catOf(item.category);
  const meta = [c.name, item.region, `x ${Math.round(item.x)}, y ${Math.round(item.y)}`].filter(Boolean).map(esc).join(' · ');
  const badge = kind === 'loc' ? (item.verified ? ' <i class="bi bi-patch-check-fill" title="Verified" style="color:var(--aqua)"></i>' : '')
    : kind === 'pin' ? ' <small style="color:var(--pink)">from link</small>' : ' <small style="color:var(--aqua)">my pin</small>';
  const src = item.source ? `<p><a href="${esc(item.source)}" target="_blank" rel="noopener noreferrer" style="color:var(--aqua)">Source</a></p>` : '';
  return `<div class="pop"><h3>${esc(item.title || 'Dropped pin')}${badge}</h3><div class="meta">${meta}</div>
    ${item.note ? `<p>${esc(item.note)}</p>` : ''}${src}
    <div class="row"><button class="btn primary" data-act="copy" data-kind="${kind}" data-idx="${esc(idx)}"><i class="bi bi-link-45deg"></i>Copy link</button>
    ${kind !== 'loc' ? `<button class="btn" data-act="submit" data-kind="${kind}" data-idx="${esc(idx)}"><i class="bi bi-send"></i>Submit</button>` : ''}
    ${kind === 'pin' ? `<button class="btn" data-act="keep" data-idx="${idx}"><i class="bi bi-bookmark"></i>Save</button>` : ''}
    ${kind === 'mine' ? `<button class="btn" data-act="forget" data-idx="${idx}"><i class="bi bi-trash"></i></button>` : ''}</div></div>`;
}

function itemFor(kind, idx) {
  if (kind === 'loc') return locations.find(l => l.id === idx);
  if (kind === 'pin') { const p = state.pins[+idx]; return p && { ...p, category: p.cat }; }
  if (kind === 'mine') return mine[+idx];
}

function renderMarkers() {
  markerLayer.clearLayers(); markers.clear();
  const add = (key, item, kind, idx, extra) => {
    if (!catVisible(item.category)) return;
    const m = L.marker(toLL(item.x, item.y), { icon: pinIcon(item.category, extra + (state.select === idx && kind === 'loc' ? ' is-selected' : '')), title: item.title || 'Pin', riseOnHover: true })
      .bindPopup(() => popupHtml(item, kind, idx), { maxWidth: 300 }).addTo(markerLayer);
    if (kind === 'loc') m.on('click', () => { state.select = idx; writeHashSoon(); renderList(); });
    markers.set(key, m);
  };
  locations.forEach(l => add('loc:' + l.id, l, 'loc', l.id, ''));
  mine.forEach((p, i) => add('mine:' + i, p, 'mine', i, ''));
  state.pins.forEach((p, i) => add('pin:' + i, { ...p, category: p.cat }, 'pin', i, 'link-pin'));
}

// ---------- panel ----------
function renderChips() {
  const all = [...locations, ...mine, ...state.pins.map(p => ({ category: p.cat }))];
  $('#chips').innerHTML = cats.map(c => {
    const n = all.filter(l => (catById[l.category] ? l.category : 'other') === c.id).length;
    return `<button type="button" class="chip" data-cat="${c.id}" aria-pressed="${catVisible(c.id)}" style="--c:${c.color}"><i class="bi ${c.icon}"></i>${esc(c.name)} <small>${n}</small></button>`;
  }).join('');
}

function renderList() {
  const rows = [];
  const push = (item, kind, idx, label) => rows.push({ item, kind, idx, label });
  state.pins.forEach((p, i) => push({ ...p, category: p.cat }, 'pin', i, 'From link'));
  mine.forEach((p, i) => push(p, 'mine', i, 'My pin'));
  searchLocations(locations, state.q).forEach(l => push(l, 'loc', l.id, l.region || ''));
  const q = state.q.toLowerCase();
  const shown = rows.filter(r => catVisible(r.item.category) && (r.kind === 'loc' || !q || [r.item.title, r.item.note].join(' ').toLowerCase().includes(q)));
  $('#list-count').textContent = `${shown.length} place${shown.length === 1 ? '' : 's'}`;
  $('#clear-link-pins').hidden = !state.pins.length;
  $('#list').innerHTML = shown.length ? shown.map(r => {
    const c = catOf(r.item.category);
    const sel = r.kind === 'loc' && state.select === r.idx ? ' is-selected' : '';
    return `<li><button type="button" class="${sel}" data-kind="${r.kind}" data-idx="${esc(r.idx)}" style="--c:${c.color}"><i class="bi ${c.icon}"></i>
      <span><b>${esc(r.item.title || 'Dropped pin')}</b><small>${esc([r.label, c.name].filter(Boolean).join(' · '))}</small></span></button></li>`;
  }).join('') : `<li class="empty">${locations.length ? 'Nothing matches.' : 'No verified locations yet. Drop a pin and share the link, or submit it to the map.'}</li>`;
}

function renderCaption() {
  const cap = $('#caption');
  cap.hidden = !state.shot;
  if (!state.shot) return;
  const sel = state.select && locations.find(l => l.id === state.select);
  const subject = sel || (state.pins.length === 1 ? { ...state.pins[0], category: state.pins[0].cat } : null);
  const title = subject ? subject.title || 'Dropped pin' : state.pins.length ? `${state.pins.length} pins` : cfg.title;
  const bits = subject ? [catOf(subject.category).name, `x ${Math.round(subject.x)}, y ${Math.round(subject.y)}`] : [];
  cap.innerHTML = `<b>${esc(title)}</b>${subject?.note ? `<div>${esc(subject.note)}</div>` : ''}<small>${esc([...bits, SITE_LABEL].join(' · '))}</small>`;
}

// ---------- dropping pins ----------
function openDraft(p) {
  if (state.shot) return;
  if (draftMarker) draftMarker.remove();
  const opts = cats.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  draftMarker = L.marker(toLL(p.x, p.y), { icon: pinIcon('other', 'link-pin') }).addTo(map)
    .bindPopup(`<form class="pop" id="draft"><h3>New pin</h3><div class="meta">x ${p.x}, y ${p.y}</div>
      <label>Title<input name="title" maxlength="80" placeholder="e.g. Rare sports car spawn" required></label>
      <label>Category<select name="cat">${opts}</select></label>
      <label>Note<textarea name="note" maxlength="280" placeholder="When, how often, what to look for"></textarea></label>
      <div class="row"><button class="btn primary" type="submit"><i class="bi bi-link-45deg"></i>Add &amp; copy link</button>
      <button class="btn" type="button" data-act="save-draft"><i class="bi bi-bookmark"></i>Save only</button></div></form>`, { maxWidth: 300 })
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
  if (state.pins.length >= MAX_PINS) { toast(`Links hold up to ${MAX_PINS} pins`); return; }
  state.pins.push({ x: +pin.x, y: +pin.y, title: String(pin.title || 'Pin').slice(0, 80), cat: catById[pin.cat || pin.category] ? (pin.cat || pin.category) : 'other', note: String(pin.note || '').slice(0, 280) });
  renderChips(); renderMarkers(); renderList(); renderCaption(); writeHash();
  if (copyIt) copy(shareUrl());
}

function submitUrl(item) {
  // Pre-fills .github/ISSUE_TEMPLATE/location.yml; field ids match its ids.
  const qs = new URLSearchParams({ template: 'location.yml', title: `[Location] ${item.title || 'New pin'}`,
    name: item.title || '', category: catOf(item.category).name, coords: `${Math.round(item.x)},${Math.round(item.y)}`,
    note: item.note || '', link: shareUrl({ ...state, select: null, view: { x: item.x, y: item.y, z: 0 }, pins: [{ x: item.x, y: item.y, title: item.title, cat: item.category, note: item.note }] }) });
  return `https://github.com/${REPO}/issues/new?${qs}`;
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
    if (kind === 'loc') state.select = idx;
    map.flyTo(toLL(item.x, item.y), Math.max(map.getZoom(), 0), { duration: 0.6 });
    map.once('moveend', () => markers.get(kind + ':' + idx)?.openPopup());
    renderList(); renderMarkers();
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
    if (act === 'save-draft') { const p = readDraft(); mine.push({ x: p.x, y: p.y, title: p.title, category: p.cat, note: p.note }); saveMine(); draftMarker.closePopup(); renderChips(); renderMarkers(); renderList(); toast('Saved to My pins (this browser)'); return; }
    const item = itemFor(kind, idx);
    if (act === 'copy' && item) {
      const st = kind === 'loc' ? { ...state, select: idx, view: { x: item.x, y: item.y, z: map.getZoom() } }
        : kind === 'pin' ? { ...state, view: { x: item.x, y: item.y, z: map.getZoom() } }
        : { ...state, select: null, view: { x: item.x, y: item.y, z: map.getZoom() }, pins: [...state.pins, { x: item.x, y: item.y, title: item.title, cat: item.category, note: item.note }] };
      copy(shareUrl(st));
    }
    if (act === 'submit' && item) window.open(submitUrl(item), '_blank', 'noopener');
    if (act === 'keep') { const p = state.pins[+idx]; mine.push({ x: p.x, y: p.y, title: p.title, category: p.cat, note: p.note }); saveMine(); renderChips(); renderMarkers(); renderList(); toast('Saved to My pins'); }
    if (act === 'forget') { mine.splice(+idx, 1); saveMine(); map.closePopup(); renderChips(); renderMarkers(); renderList(); }
  });
  // Someone (or an agent) edited the hash: follow it.
  addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h !== lastHash) applyState(parseState(h), { fly: false }); });
}

// ---------- public API for agents (documented in llms.txt) ----------
function idle() {
  // Resolves once the view has settled and the base image has painted.
  // Polls instead of waiting on events, which may already have fired; gives up after 5 s.
  const start = performance.now();
  return new Promise(res => {
    const img = baseLayer.getElement?.();
    let still = 0;
    const tick = () => {
      const moving = map._animatingZoom || map._panAnim?._inProgress || map._flyToFrame;
      const loaded = !img || (img.complete && img.naturalWidth > 0) || (cfg.tiles && !baseLayer._loading);
      still = !moving && loaded ? still + 1 : 0;
      if (still >= 3 || performance.now() - start > 5000) res(); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

function exposeApi() {
  const view = st => { applyState(st); return idle(); };
  window.LeonidaMap = {
    version: 1, ready,
    locations: () => locations.map(l => ({ ...l, url: shareUrl({ view: { x: l.x, y: l.y, z: 0 }, select: l.id, pins: [], cats: null, q: '', shot: false }) })),
    categories: () => cats.map(c => ({ id: c.id, name: c.name })),
    regions: () => (cfg.regions || []).map(r => ({ ...r })),
    search: text => searchLocations(locations, text),
    getState: () => { writeHash(); return JSON.parse(JSON.stringify(state)); },
    shareUrl: () => { writeHash(); return shareUrl(); },
    urlFor: st => SITE + '#' + buildState({ view: null, select: null, pins: [], cats: null, q: '', shot: false, ...st }),
    goTo: (x, y, z = 0) => view({ ...state, view: { x, y, z } }),
    select: (id, z = 0) => { const l = locations.find(x => x.id === id); if (!l) throw new Error('Unknown location id: ' + id); return view({ ...state, select: id, view: { x: l.x, y: l.y, z } }); },
    addPin: pin => { addPin(pin); return idle(); },
    clearPins: () => view({ ...state, pins: [] }),
    setCategories: ids => view({ ...state, cats: ids && ids.length ? ids : null }),
    setShot: on => view({ ...state, shot: !!on }),
    setState: st => view(parseState(typeof st === 'string' ? st : buildState(st))),
    idle,
  };
}

async function main() {
  [cfg, cats, locations] = await Promise.all([loadJson('data/map.json'), loadJson('data/categories.json'), loadJson('data/locations.json')]);
  catById = Object.fromEntries(cats.map(c => [c.id, c]));
  mine = loadMine();
  $('#placeholder-note').hidden = !cfg.placeholder;
  buildMap(); wire(); exposeApi();
  applyState(parseState(location.hash || location.search));
  await idle();
  document.documentElement.dataset.ready = '1'; // lets screenshot tools wait on a selector
  readyResolve(window.LeonidaMap);
}
main().catch(err => { console.error(err); document.body.insertAdjacentHTML('beforeend', `<p class="toast show">Map failed to load: ${esc(err.message)}</p>`); });
