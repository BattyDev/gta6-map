// Customization browser: Items, Stores and Magazine Styles over data/leonida-customization.json.
// The address holds the view, filters and any open detail, so every state is a link. Opening a
// detail pushes a history entry (Back closes it); filters replace the current one.
import { TYPE_NAMES, TYPE_ORDER, TYPE_ICONS, ACQ_NAMES, STORE_TYPES, CHARACTERS, scopeLabel, chapterText, forCharacter,
  charactersText, groupKey, indexCustomization, whereToGet, applyAfterScan, filterItems } from './custom-data.js';
import { photosHtml, dropBrokenPhotos } from './custom-media.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safe = u => /^https?:\/\//i.test(String(u || ''));
const ext = (u, t) => (safe(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>` : '');
const money = n => '$' + Number(n).toLocaleString('en-US');
const PAGE = 60;
const FILTERS = ['view', 'char', 'type', 'acq', 'store', 'zone', 'q', 'stype'];
const DETAILS = ['item', 'shop', 'mag'];

const data = await (await fetch('../data/leonida-customization.json')).json();
const ix = indexCustomization(data);
const srcUrl = key => data.sources?.[key]?.url;
const srcName = key => data.sources?.[key]?.name || key;
const mapLink = pin => `../#p=${encodeURIComponent(pin).replace(/%3A/g, ':')}`;
let shown = PAGE;
// Photo links arrive after the first paint; the page works without them.
let media = null, mediaFailed = false;
const photos = (refs, title) => (refs?.length ? `${title ? `<h4>${esc(title)}</h4>` : ''}<div class="photos">${photosHtml(media, refs)}</div>` : '');
const camera = has => (has ? '<i class="bi bi-camera has-photo" role="img" aria-label="Photo available"></i>' : '');

// ---------- address <-> state ----------
const readUrl = () => Object.fromEntries([...FILTERS, ...DETAILS].map(k => [k, new URLSearchParams(location.search).get(k) || '']));
let st = readUrl();
function urlFor(next) {
  const qs = new URLSearchParams();
  for (const k of [...FILTERS, ...DETAILS]) if (next[k] && !(k === 'view' && next[k] === 'items')) qs.set(k, next[k]);
  const s = qs.toString().replace(/%3A/g, ':').replace(/%2C/g, ',');
  return location.pathname + (s ? '?' + s : '');
}
// Detail links are real links (open in a new tab, share), handled in-page with pushState.
const detailHref = (k, id) => urlFor({ ...st, item: '', shop: '', mag: '', [k]: id });
function go(next, { push = false } = {}) {
  st = { ...st, ...next };
  history[push ? 'pushState' : 'replaceState']({ cust: 1 }, '', urlFor(st));
  render();
}
addEventListener('popstate', () => { st = readUrl(); render(); });

// ---------- filters ----------
const f = $('#filters');
const opts = (pairs, all) => `<option value="">${esc(all)}</option>` + pairs.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
const count = (arr, key) => arr.reduce((m, x) => (m[key(x)] = (m[key(x)] || 0) + 1, m), {});
const typeCounts = count(data.items, i => i.type), acqCounts = count(data.items, i => i.acquisition);
f.type.innerHTML = opts(TYPE_ORDER.filter(t => typeCounts[t]).map(t => [t, `${TYPE_NAMES[t]} (${typeCounts[t]})`]), 'Every type');
f.acq.innerHTML = opts(Object.keys(ACQ_NAMES).filter(a => acqCounts[a]).map(a => [a, `${ACQ_NAMES[a]} (${acqCounts[a]})`]), 'Any way to unlock');
f.store.innerHTML = opts(data.stores.filter(s => ix.inventory.get(s.id)?.length).sort((a, b) => a.name.localeCompare(b.name)).map(s => [s.id, s.name]), 'Every store');
const zones = [...new Set(data.items.map(i => i.zone).filter(Boolean))].sort();
f.zone.innerHTML = opts(zones.map(z => [z, z]), 'Any body area');
f.stype.innerHTML = opts(Object.entries(STORE_TYPES), 'Every kind of store');
f.addEventListener('input', e => {
  const el = e.target; if (!el.name) return;
  shown = PAGE;
  go({ [el.name]: el.value, ...(el.name === 'type' && el.value !== 'tattoo' ? { zone: '' } : {}) });
});
document.querySelectorAll('.tabs button').forEach(b => (b.onclick = () => { shown = PAGE; go({ view: b.dataset.view, item: '', shop: '', mag: '' }); }));
$('#more').onclick = () => { shown += PAGE * 2; renderList(); };

function syncForm() {
  const view = st.view || 'items';
  for (const el of f.elements) {
    if (el.type === 'radio') el.checked = el.value === (st.char || '');
    else if (el.name) el.value = st[el.name] || '';
    if (el.dataset.for) el.hidden = el.dataset.for !== view || (el.name === 'zone' && st.type !== 'tattoo');
  }
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.view === view)));
}

// ---------- shared bits ----------
function swatch(it, big = false) {
  const cols = (it.colorways?.length ? it.colorways.map(c => c.hex) : it.colors || []).filter(Boolean).slice(0, big ? 12 : 4);
  if (cols.length) return `<span class="sw${big ? ' big' : ''}" aria-hidden="true">${cols.map(c => `<i style="background:${esc(c)}"></i>`).join('')}</span>`;
  return `<span class="sw icon" aria-hidden="true"><i class="bi ${TYPE_ICONS[it.type] || 'bi-tag'}"></i></span>`;
}
const chapterTag = rec => (chapterText(rec) ? `<span class="tag">${esc(chapterText(rec))}</span>` : '');
const editionTag = rec => ((rec.tags || []).includes('ultimate') || rec.ultimateEdition ? '<span class="tag ue">Ultimate Edition</span>' : '');
const priceRange = r => (r && Number.isFinite(r[0]) ? (r[1] && r[1] !== r[0] ? `${money(r[0])}–${money(r[1])}` : money(r[0])) : null);
function locationLinks(locs) {
  if (!locs.length) return '<p class="muted">Not on the map yet.</p>';
  return `<ul class="locs">${locs.map(l => `<li><a class="maplink" href="${mapLink(l.mapPinId)}"><i class="bi bi-geo-alt-fill"></i>${esc(l.label)}</a> <small>${esc(l.near || '')}</small></li>`).join('')}</ul>`;
}
const itemSource = it => (it.sourceUrl ? ext(it.sourceUrl, 'Source: GTA6Help') : ext(srcUrl(it.source), 'Source: ' + srcName(it.source)));

// ---------- lists ----------
function groupedItems() {
  const items = filterItems(data.items, st);
  const seen = new Map();
  for (const it of items) { const k = groupKey(it); if (!seen.has(k)) seen.set(k, []); seen.get(k).push(it); }
  return [...seen.values()];
}
function renderList() {
  const view = st.view || 'items';
  let rows = [];
  if (view === 'items') {
    const groups = groupedItems();
    $('#count').textContent = `${groups.length.toLocaleString('en-US')} design${groups.length === 1 ? '' : 's'}`;
    rows = groups.slice(0, shown).map(g => {
      const it = g[0], shops = new Set(g.flatMap(x => (x.offers || []).map(o => o.storeId))).size;
      return `<li><a class="row" href="${esc(detailHref('item', it.id))}" data-open="item" data-id="${esc(it.id)}">${swatch(it)}
        <span><b>${esc(it.name)}</b><small>${esc(TYPE_NAMES[it.type] || it.type)}${it.zone ? ' · ' + esc(it.zone) : ''} · ${esc(charactersText(it))} · ${esc(ACQ_NAMES[it.acquisition] || it.acquisition)}${shops ? ` · ${shops} store${shops === 1 ? '' : 's'}` : ''}</small></span>${camera(media?.items[it.id])}${chapterTag(it)}${editionTag(it)}</a></li>`;
    });
    $('#more').hidden = groups.length <= shown;
  } else if (view === 'stores') {
    const q = (st.q || '').toLowerCase();
    const stores = data.stores.filter(s => (!st.stype || s.type === st.stype) && (!q || s.name.toLowerCase().includes(q))
      && (!st.char || (ix.inventory.get(s.id) || []).some(({ item }) => forCharacter(item, st.char)))).sort((a, b) => a.name.localeCompare(b.name));
    $('#count').textContent = `${stores.length} store${stores.length === 1 ? '' : 's'}`;
    rows = stores.slice(0, shown).map(s => {
      const n = (ix.inventory.get(s.id) || []).filter(({ item }) => forCharacter(item, st.char)).length;
      return `<li><a class="row" href="${esc(detailHref('shop', s.id))}" data-open="shop" data-id="${esc(s.id)}"><span class="sw icon"><i class="bi ${s.type === 'hair' ? 'bi-scissors' : s.type === 'tattoos' ? 'bi-vector-pen' : 'bi-shop'}"></i></span>
        <span><b>${esc(s.name)}</b><small>${esc(STORE_TYPES[s.type] || s.type)} · ${s.locations.length || 'no'} map location${s.locations.length === 1 ? '' : 's'} · ${n} listed item${n === 1 ? '' : 's'}</small></span>${editionTag(s)}</a></li>`;
    });
    $('#more').hidden = stores.length <= shown;
  } else {
    const q = (st.q || '').toLowerCase();
    const mags = data.magazines.filter(m => (!st.char || m.unlocks.some(u => forCharacter(u, st.char)))
      && (!q || [m.family, m.pinLabel, m.hint, ...m.unlocks.flatMap(u => [u.name, ...(u.aliases || [])])].join(' ').toLowerCase().includes(q)));
    $('#count').textContent = `${mags.length} magazine${mags.length === 1 ? '' : 's'}`;
    rows = mags.map(m => `<li><a class="row" href="${esc(detailHref('mag', m.id))}" data-open="mag" data-id="${esc(m.id)}"><span class="sw icon"><i class="bi bi-journal-richtext"></i></span>
      <span><b>${esc(m.unlocks.map(u => u.name).join(' & '))}</b><small>${esc(m.family)} · apply at ${m.applyAt === 'hair' ? 'a salon' : 'a tattoo parlor'} · ${esc([...new Set(m.unlocks.flatMap(u => u.characters?.length ? u.characters : ['jason', 'lucia']))].map(c => CHARACTERS[c]).join(' & '))}</small></span>${m.prerequisite ? '<span class="tag">Prerequisite</span>' : ''}</a></li>`);
    $('#more').hidden = true;
  }
  $('#rows').innerHTML = rows.join('') || '<li class="muted">Nothing matches.</li>';
}
$('#rows').addEventListener('click', e => {
  const a = e.target.closest('a[data-open]'); if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault(); go({ item: '', shop: '', mag: '', [a.dataset.open]: a.dataset.id }, { push: true });
});

// ---------- details ----------
function itemDetail(id) {
  const it = ix.itemById.get(id); if (!it) return null;
  const group = ix.groups.get(groupKey(it)) || [it];
  const mag = ix.magByItem.get(it.id) || group.map(x => ix.magByItem.get(x.id)).find(Boolean);
  const colorways = it.colorways?.length ? `<h3>Colorways</h3><ul class="cw">${it.colorways.map(c => `<li>${c.hex ? `<i style="background:${esc(c.hex)}"></i>` : ''}<b>${esc(c.name)}</b>${Number.isFinite(c.price) ? ` <small>${money(c.price)} (source price)</small>` : ''}${c.retired ? ' <small>retired</small>' : ''}
      ${c.storeIds?.length ? `<small class="cw-stores">At ${c.storeIds.map(s => esc(ix.storeById.get(s)?.name || s)).join(', ')}</small>` : ''}</li>`).join('')}</ul>` : '';
  const entries = group.map(x => {
    const where = whereToGet(x, ix);
    const variants = (x.variants || []).filter(v => v.label || v.pack);
    return `<section class="entry${x.id === it.id ? ' is-current' : ''}" id="entry-${esc(x.id)}">
      ${variants.length ? `<p class="muted">Variants: ${variants.map(v => esc([v.label, v.pack, Number.isFinite(v.price) ? money(v.price) : null].filter(Boolean).join(' '))).join(' · ')}</p>` : ''}
      ${chapterText(x) ? `<p>${chapterTag(x)} ${x.chapterSource ? ext(srcUrl(x.chapterSource), srcName(x.chapterSource)) : ''}</p>` : ''}
      ${where.length ? where.map(w => `<div class="offer"><p><a href="${esc(detailHref('shop', w.store.id))}" data-open="shop" data-id="${esc(w.store.id)}"><b>${esc(w.store.name)}</b></a>
          <span class="scope scope-${esc(w.offer.scope)}">${esc(w.scope)}</span>${w.price !== null ? ` <b class="price">${money(w.price)}</b> <small>at this shop</small>` : ''}</p>${locationLinks(w.locations)}</div>`).join('')
        : `<p>${esc(ACQ_NAMES[x.acquisition] || 'Not sold in a store')}.</p>`}
      <p class="src">${itemSource(x)}</p></section>`;
  }).join('');
  return `<p class="kind">${esc(TYPE_NAMES[it.type] || it.type)}${it.zone ? ' · ' + esc(it.zone) : ''} · ${esc(charactersText(it))}</p>
    <h2 id="sheet-title">${swatch(it, true)} ${esc(it.name)}</h2>
    <p>${chapterTag(it)}${editionTag(it)}<span class="tag">${esc(ACQ_NAMES[it.acquisition] || it.acquisition)}</span>${it.brand ? ` <span class="muted">${esc(it.brand)}</span>` : ''}</p>
    ${priceRange(it.catalogPriceRange) ? `<p class="muted">Catalog price (source-level, may differ by branch): ${priceRange(it.catalogPriceRange)}</p>` : ''}
    ${media ? (media.items[it.id] ? `<h3>Photo</h3>${photos(media.items[it.id])}` : '<p class="muted">No verified photo yet.</p>') : mediaFailed ? '' : '<p class="muted">Looking for a photo…</p>'}
    ${mag ? `<p class="maglink"><i class="bi bi-journal-richtext"></i> Unlocked by a magazine: <a href="${esc(detailHref('mag', mag.id))}" data-open="mag" data-id="${esc(mag.id)}">${esc(mag.family)}: ${esc(mag.unlocks.map(u => u.name).join(' & '))}</a></p>` : ''}
    ${colorways}
    <h3 class="where">Where to buy or apply${group.length > 1 ? ` <small>${group.length} shop-specific entries</small>` : ''}</h3>${entries}`;
}

function storeDetail(id) {
  const s = ix.storeById.get(id); if (!s) return null;
  const inv = (ix.inventory.get(s.id) || []).filter(({ item }) => forCharacter(item, st.char));
  const byType = new Map();
  for (const row of inv) { const a = byType.get(row.item.type) || []; a.push(row); byType.set(row.item.type, a); }
  const notes = ix.notesByStore.get(s.id) || [];
  const scopes = [...new Set(inv.map(r => r.offer.scope))];
  return `<p class="kind">${esc(STORE_TYPES[s.type] || s.type)}</p><h2 id="sheet-title">${esc(s.name)}</h2>
    <p>${editionTag(s)}${s.editionSource ? ' ' + ext(srcUrl(s.editionSource), srcName(s.editionSource)) : ''}${scopes.map(sc => `<span class="scope scope-${esc(sc)}">${esc(scopeLabel({ scope: sc }))}</span>`).join(' ')}</p>
    ${notes.map(n => `<p class="note"><b>${esc(n.name)}</b>${n.edition === 'ultimate' ? ' (Ultimate Edition)' : ''}${chapterText(n) ? ` · ${esc(chapterText(n))}` : ''}${n.note ? `. ${esc(n.note)}` : ''} ${ext(srcUrl(n.source), srcName(n.source))}</p>`).join('')}
    <h3>On the map</h3>${locationLinks(s.locations)}
    <h3>Listed items <small>${inv.length}${st.char ? ' for ' + CHARACTERS[st.char] : ''}</small></h3>
    ${[...byType].sort((a, b) => TYPE_ORDER.indexOf(a[0]) - TYPE_ORDER.indexOf(b[0])).map(([t, rows]) => `<details${byType.size <= 2 ? ' open' : ''}><summary>${esc(TYPE_NAMES[t] || t)} <small>${rows.length}</small></summary><ul class="inv">${
      rows.map(({ item, offer }) => `<li><a href="${esc(detailHref('item', item.id))}" data-open="item" data-id="${esc(item.id)}">${swatch(item)}${esc(item.name)}</a> <small>${esc(charactersText(item))}${Number.isFinite(offer.price) ? ' · ' + money(offer.price) : ''}</small></li>`).join('')}</ul></details>`).join('') || '<p class="muted">No items listed for this store.</p>'}`;
}

function magDetail(id) {
  const m = ix.magById.get(id); if (!m) return null;
  const apply = applyAfterScan(m, ix);
  return `<p class="kind">${esc(m.family)} · ${esc(m.pinLabel)}</p><h2 id="sheet-title">${esc(m.unlocks.map(u => u.name).join(' & '))}</h2>
    <section class="step"><h3><span class="n">1</span>Scan it</h3>
      <p>${esc(m.hint)}.</p>
      ${m.prerequisite ? `<p class="note"><b>Reported prerequisite:</b> ${esc(m.prerequisite)}</p>` : ''}
      <p class="muted">${chapterText(m) ? esc(chapterText(m)) : 'Chapter: unknown'}.</p>
      ${photos(media?.magazines[m.id]?.magazine, 'Magazine pickup')}
      <p><a class="cta" href="${mapLink(m.mapPinId)}"><i class="bi bi-geo-alt-fill"></i> Find on map</a></p></section>
    <section class="step"><h3><span class="n">2</span>What it unlocks</h3><ul class="unlocks">${m.unlocks.map(u => `<li><b>${esc(u.name)}</b> <small>${esc(TYPE_NAMES[u.type] || u.type)} · ${esc(charactersText(u))}${u.aliases?.length ? ` · also called ${esc(u.aliases.join(', '))}` : ''}</small>
      ${Number.isFinite(u.guidePrice) ? `<br><small>Guide price to apply: ${money(u.guidePrice)} (from the magazine guide; a shop's own price can differ)</small>` : ''}</li>`).join('')}</ul>
      ${photos(media?.magazines[m.id]?.look, 'Finished look')}</section>
    <section class="step"><h3><span class="n">3</span>Apply after scanning <small>at ${m.applyAt === 'hair' ? 'a salon' : 'a tattoo parlor'}</small></h3>
      ${apply.map(a => `<h4>${esc(a.unlock.name)}</h4>${a.shops.length ? a.shops.map(w => `<div class="offer"><p><a href="${esc(detailHref('shop', w.store.id))}" data-open="shop" data-id="${esc(w.store.id)}"><b>${esc(w.store.name)}</b></a>
        <span class="scope scope-${esc(w.offer.scope)}">${esc(w.scope)}</span>${w.price !== null ? ` <b class="price">${money(w.price)}</b> <small>in-shop price</small>` : ''}
        · <a href="${esc(detailHref('item', w.item.id))}" data-open="item" data-id="${esc(w.item.id)}">item details</a></p>${locationLinks(w.locations)}</div>`).join('')
        : '<p class="muted">No shop listing found in the data yet.</p>'}`).join('')}</section>
    <p class="src">Sources: ${m.sources.map(k => ext(srcUrl(k), srcName(k))).filter(Boolean).join(' · ')}</p>`;
}

function renderSheet() {
  const kind = DETAILS.find(k => st[k]);
  const html = kind && (kind === 'item' ? itemDetail(st.item) : kind === 'shop' ? storeDetail(st.shop) : magDetail(st.mag));
  $('#sheet').hidden = !html;
  document.body.classList.toggle('sheet-open', !!html);
  if (!html) return;
  $('#sheet-body').innerHTML = html;
  $('#sheet .sheet-card').scrollTop = 0;
  if (kind === 'item') document.getElementById('entry-' + st.item)?.scrollIntoView({ block: 'nearest' });
  document.title = `${$('#sheet-title').textContent.trim()} | GTA VI customization`;
}
$('#sheet-body').addEventListener('click', e => {
  const a = e.target.closest('a[data-open]'); if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault(); go({ item: '', shop: '', mag: '', [a.dataset.open]: a.dataset.id }, { push: true });
});
// Close: step back if this page opened the detail, else drop it from the address.
function closeSheet() { if (history.state?.cust) history.back(); else go({ item: '', shop: '', mag: '' }); }
$('#sheet-close').onclick = closeSheet;
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });

function render() {
  syncForm(); renderList(); renderSheet();
  if (!DETAILS.some(k => st[k])) document.title = 'GTA VI clothes, hair, tattoos and magazine styles | Leonida Field Map';
  document.documentElement.dataset.ready = '1';
}
dropBrokenPhotos($('#sheet-body'));
render();
fetch('../data/customization-media-styles.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(d => { media = d; }, () => { mediaFailed = true; }).then(() => {
  // Redraw in place: keep the reader's scroll and any opened groups.
  const card = $('#sheet .sheet-card'), y = card.scrollTop, open = [...document.querySelectorAll('#sheet details')].map(d => d.open);
  render();
  document.querySelectorAll('#sheet details').forEach((d, i) => { d.open = open[i] ?? d.open; });
  card.scrollTop = y; document.documentElement.dataset.photos = media ? 'ready' : 'failed';
});
