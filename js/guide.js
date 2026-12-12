// Guide page: builds a printable list (or route) of car-related places from data/lookup/*.json.
// Every choice lives in the page address, so a guide is a link you can send, and a bot can build one.
import { routeOrder, distance, fmtDistance } from './places.js';
import { buildState, MAX_PINS } from './state.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const params = new URLSearchParams(location.search);
const st = { set: params.get('set') || '', ids: (params.get('ids') || '').split(',').map(s => s.trim()).filter(Boolean), q: params.get('q') || '', route: params.get('route') === '1', title: params.get('title') || '' };
const RATING_NAMES = { speed: 'speed', acceleration: 'acceleration', asphaltHandling: 'handling', offRoadHandling: 'off-road', strength: 'strength' };

const index = await (await fetch('../data/lookup/index.json')).json();
const groups = Object.fromEntries(await Promise.all(index.groups.map(async g => [g.id, (await (await fetch(`../data/lookup/${g.id}.json`)).json()).places])));
const byId = new Map(Object.values(groups).flat().map(p => [p.id, p]));
if (!st.set && !st.ids.length) st.set = 'vehicles';

$('#set').innerHTML = (st.ids.length ? '<option value="">Your picks</option>' : '') + index.groups.map(g => `<option value="${g.id}">${esc(g.name)} (${g.count})</option>`).join('');
$('#set').value = st.ids.length ? '' : st.set;
$('#q').value = st.q; $('#route').checked = st.route;

function chosen() {
  let list = st.ids.length && !st.set ? st.ids.map(id => byId.get(id)).filter(Boolean) : (groups[st.set] || []);
  const q = st.q.trim().toLowerCase();
  if (q) list = list.filter(p => [p.name, p.kind, p.area, p.vehicle?.class, p.vehicle?.name].join(' ').toLowerCase().includes(q));
  return st.route ? routeOrder(list) : list;
}

function render() {
  const list = chosen();
  const groupName = index.groups.find(g => g.id === st.set)?.name;
  const title = st.title || (st.ids.length && !st.set ? 'Your picks' : groupName || 'Guide') + (st.q ? `: “${st.q}”` : '');
  $('#title').textContent = title; document.title = `${title} | Leonida Field Map guide`;
  let total = 0;
  $('#sub').textContent = `${list.length} place${list.length === 1 ? '' : 's'}${st.route ? ', ordered as a route from the first' : ''}. Coordinates are game metres (x east, y north).`;
  $('#stops').innerHTML = list.length ? list.map((p, i) => {
    const leg = st.route && i ? distance(list[i - 1], p) : 0; total += leg;
    const r = p.vehicle?.ratings ? Object.entries(p.vehicle.ratings).map(([k, v]) => `${RATING_NAMES[k] || k} ${v}`).join(', ') : '';
    return `<article class="stop">
      ${p.image ? `<a href="${esc(p.page)}"><img src="${esc(p.image.replace('https://battydev.com/gta6-map/', '../'))}" width="960" height="600" alt="Map of ${esc(p.area)} with ${esc(p.name)} marked" loading="lazy"></a>` : '<div class="noimg">No map picture yet</div>'}
      <div><h2><span class="n">${i + 1}</span>${esc(p.name)}</h2>
        ${leg ? `<p class="leg">${fmtDistance(leg)} from stop ${i}</p>` : ''}
        <p>${esc(p.kind)}${p.area ? ` in ${esc(p.area)}` : ''}. x ${p.x}, y ${p.y}.${p.position ? ` Position: ${esc(p.position)}.` : ''}</p>
        <p><b>Available from:</b> ${p.availability ? `${esc(p.availability.label)}: ${esc(p.availability.trigger || '')}${p.availability.condition ? '. ' + esc(p.availability.condition) : ''}` : 'Unknown'}</p>
        ${p.vehicle ? `<p>${esc(p.vehicle.name)}${p.vehicle.class ? `, ${esc(p.vehicle.class)}` : ''}${r ? `. Menu ratings (${p.vehicle.ratingsFor}): ${esc(r)}` : ''}.</p>` : ''}
        <p><a href="${esc(p.map)}">Open on the map</a> · <a href="${esc(p.page)}">Details and sources</a></p>
        <p class="credit">${esc(p.map)}</p></div></article>`;
  }).join('') + (st.route && list.length > 1 ? `<p class="leg">Total, straight-line: ${fmtDistance(total)}</p>` : '') : '<p>No places match.</p>';
  // The same places as link pins on the map (a link holds at most MAX_PINS).
  const pins = list.slice(0, MAX_PINS).map((p, i) => ({ x: p.x, y: p.y, title: `${st.route ? i + 1 + '. ' : ''}${p.name}`, cat: p.vehicle ? 'vehicles' : 'other', note: p.area || '' }));
  $('#onmap').href = '../#' + buildState({ view: null, select: null, pins, cats: null, q: '', shot: false });
  $('#onmap').textContent = list.length > MAX_PINS ? `Show the first ${MAX_PINS} on the map` : 'Show these on the map';
  const qs = new URLSearchParams();
  if (st.set) qs.set('set', st.set); else if (st.ids.length) qs.set('ids', st.ids.join(','));
  if (st.q) qs.set('q', st.q); if (st.route) qs.set('route', '1'); if (st.title) qs.set('title', st.title);
  history.replaceState(null, '', '?' + qs.toString().replace(/%2C/g, ',').replace(/%3A/g, ':'));
  document.documentElement.dataset.ready = '1';
}

$('#set').onchange = e => { st.set = e.target.value; if (st.set) st.title = ''; render(); };
$('#q').oninput = e => { st.q = e.target.value; render(); };
$('#route').onchange = e => { st.route = e.target.checked; render(); };
$('#print').onclick = () => print();
render();
