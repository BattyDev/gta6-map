// URL <-> map state. Pure functions with no DOM access, so the same grammar
// runs in the page, in tools/screenshot.mjs and in the node tests.
//
// Everything lives in the hash (#...) so changing the view never reloads the
// page and GitHub Pages never sees the parameters. A ?query works too, for
// tools that strip hashes.
//
//   v=x,y,z            view centre in GTA VI game metres (x east, y north) and zoom (0..7)
//   p=<id>             select a place by its stable id (data/leonida-pins.json or data/locations.json)
//   pin=x,y|Title|cat|Note   a pin carried by the link itself, game metres; repeatable
//   cat=a,b            only show these categories
//   ch=2,3,cond,unknown  only show places available from these chapters (absent: all, Unknown included)
//   q=text             search box text
//   shot=1             screenshot mode: no panels, caption bar only

export const MAX_PINS = 25;

function num(s) { const n = Number(s); return Number.isFinite(n) ? n : null; }

export function parseState(input) {
  const raw = String(input || '').replace(/^[#?]/, '');
  const qs = new URLSearchParams(raw);
  const st = { view: null, select: null, pins: [], cats: null, ch: null, q: '', shot: false };

  const v = qs.get('v');
  if (v) {
    const [x, y, z] = v.split(',').map(num);
    if (x !== null && y !== null) st.view = { x, y, z: z ?? null };
  }
  const p = qs.get('p'); if (p) st.select = p.trim();
  for (const pin of qs.getAll('pin').slice(0, MAX_PINS)) {
    const [xy, title = '', cat = '', note = ''] = pin.split('|');
    const [x, y] = (xy || '').split(',').map(num);
    if (x === null || y === null) continue;
    st.pins.push({ x, y, title: title.trim().slice(0, 80), cat: cat.trim() || 'other', note: note.trim().slice(0, 280) });
  }
  const cat = qs.get('cat');
  if (cat !== null) st.cats = cat.split(',').map(s => s.trim()).filter(Boolean);
  const ch = qs.get('ch');
  if (ch !== null) st.ch = ch.split(',').map(s => s.trim()).filter(Boolean);
  st.q = (qs.get('q') || '').slice(0, 80);
  st.shot = ['1', 'true', 'yes'].includes((qs.get('shot') || '').toLowerCase());
  return st;
}

// Pipes separate pin fields, so they are swapped out of user text.
const clean = s => String(s || '').replace(/\|/g, '/').trim();

export function buildState(st) {
  const qs = new URLSearchParams();
  if (st.view) {
    const z = st.view.z === null || st.view.z === undefined ? '' : ',' + (+st.view.z.toFixed(2));
    qs.set('v', `${Math.round(st.view.x)},${Math.round(st.view.y)}${z}`);
  }
  if (st.select) qs.set('p', st.select);
  for (const pin of (st.pins || []).slice(0, MAX_PINS)) {
    const parts = [`${Math.round(pin.x)},${Math.round(pin.y)}`, clean(pin.title), clean(pin.cat), clean(pin.note)];
    while (parts.length > 1 && !parts[parts.length - 1]) parts.pop(); // keep links short
    qs.append('pin', parts.join('|'));
  }
  if (st.cats) qs.set('cat', st.cats.join(','));
  if (st.ch) qs.set('ch', st.ch.join(','));
  if (st.q) qs.set('q', st.q);
  if (st.shot) qs.set('shot', '1');
  // URLSearchParams escapes commas, pipes and colons (place ids use them); put them back so links stay readable.
  return qs.toString().replace(/%2C/g, ',').replace(/%7C/g, '|').replace(/%3A/g, ':');
}

// Within `max` edits (insert, delete, swap a letter)? Bounded, so it stays fast over 10,000 places.
function near(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return false;
    prev = cur;
  }
  return prev[b.length] <= max;
}
const fold = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Case- and accent-insensitive search over title, category, tags and notes. Exact title hits come
// first, then other exact hits; near misses only when there are no exact hits ("toroz" finds
// Toros; words of 4+ letters allow one typo, 8+ letters two).
export function searchLocations(list, text) {
  const t = fold(text).trim();
  if (!t) return list.slice();
  const words = t.split(/\s+/);
  const scored = [];
  for (const loc of list) {
    const title = fold(loc.title);
    const hay = fold([loc.title, loc.category, loc.subName, loc.region, ...(loc.tags || []), loc.note].join(' '));
    let rank;
    if (words.every(w => title.includes(w))) rank = 0;
    else if (words.every(w => hay.includes(w))) rank = 1;
    else {
      const tokens = hay.split(/[^a-z0-9]+/).filter(Boolean);
      const ok = words.every(w => hay.includes(w) || (w.length >= 4 && tokens.some(k => near(w, k, w.length >= 8 ? 2 : 1))));
      if (!ok) continue;
      rank = 2;
    }
    scored.push([rank, loc]);
  }
  // Near misses only when nothing matched exactly: "donk" should not also list every "dock".
  const exact = scored.some(s => s[0] < 2);
  return scored.filter(s => !exact || s[0] < 2).sort((a, b) => a[0] - b[0]).map(s => s[1]);
}
