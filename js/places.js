// Shared by the map (js/app.js), the static page builder (tools/build-pages.mjs), the guide page
// and the tests, so they all agree on what a place is, how sure its position is and where its page lives.
// Plain ES module with no DOM access: it runs in the browser and in Node.

// How each position was established. [label, css class, explanation]
export const VERIFY = {
  game_files: ['Game files', 'tag-verified', 'Position from the game files, through GTAVIMap.'],
  external_dataset: ['GTADB', 'tag-ext', 'Position from the gtadb.org landmarks dataset.'],
  screenshot_derived: ['Approximate', 'tag-approx', 'Placed from an in-game map screenshot. Accurate to about a city block.'],
  description_derived: ['Neighbourhood estimate', 'tag-approx', 'Placed from a written description. Only the neighbourhood is reliable.'],
  player_report: ['Player report', 'tag-approx', 'Reported by a player through the map. Not yet checked against the game files.'],
};

// The car-focused places that get a plain HTML page, a map picture and a lookup entry.
// Grouped so a bot can fetch only what it needs: data/lookup/<group>.json.
export const STATIC_GROUPS = {
  vehicles: { name: 'Vehicles', subs: ['standout-vehicles', 'contact-cars'], player: 'vehicles' },
  'car-shops': { name: 'Mod shops, Pay \u2019n\u2019 Spray and car washes', subs: ['mod-shops', 'pay-n-spray', 'car-washes'] },
  'car-meets': { name: 'Car meets', subs: ['car-meets'] },
  wildlife: { name: 'Rare wildlife', subs: ['rare-animals'] },
};
export function staticGroup(loc) {
  for (const [id, g] of Object.entries(STATIC_GROUPS)) if (g.subs.includes(loc.sub) || (g.player && loc.verification === 'player_report' && loc.category === g.player)) return id;
  return null;
}

/** Folds the export's fine categories onto the legend chips and merges curated and player-reported places. */
export function buildPlaces(pinData, cats, curated = [], veh = null, availability = null) {
  const catById = Object.fromEntries(cats.map(c => [c.id, c]));
  const sub = Object.fromEntries(pinData.categories.map(c => [c.id, c]));
  const chipFor = {};
  for (const c of pinData.categories) chipFor[c.id] = (cats.find(k => k.from?.includes(c.id)) || cats.find(k => k.fromGroups?.includes(c.group)) || catById.other).id;
  const zone = p => p.near || (p.area || '').split(', ').slice(-2).join(', ');
  // A curated or player-reported car names its catalog entry itself (l.vehicle), so a re-import of the
  // vehicle snapshot can't drop it. It joins the export's vehicle pins for the card and the place page.
  if (veh) for (const l of curated) if (l.vehicle && !veh.vehiclePins?.[l.id]) (veh.vehiclePins ||= {})[l.id] = l.vehicle;
  // Vehicle class and model name make "donk" or "toros" findable even when the pin's own name differs.
  const vehTags = id => {
    const vp = veh?.vehiclePins?.[id], v = vp && veh.vehicles?.[vp.vehicleId], base = v?.baseVehicleId && veh.vehicles?.[v.baseVehicleId];
    return [v?.class, v?.name, base?.name, vp?.appearance].filter(Boolean);
  };
  const fromExport = pinData.pins.map(p => ({
    id: p.id, title: p.name, category: chipFor[p.category] || 'other', sub: p.category, subName: sub[p.category]?.name || p.category,
    x: p.x, y: p.y, region: p.area || p.near || '', zone: zone(p), tags: [sub[p.category]?.name, p.near, ...vehTags(p.id)].filter(Boolean),
    source: p.mapUrl, origin: p.source, verification: p.verification, lastChecked: p.lastChecked,
  }));
  const own = curated.map(l => ({ ...l, zone: l.region || '', subName: l.subName || (l.verification === 'player_report' ? 'Player reports' : undefined) }));
  const all = [...own, ...fromExport];
  const avail = availabilityById(availability);
  for (const l of all) { const a = avail.get(l.id); if (a) { l.avail = a; l.tags = [...(l.tags || []), a.label, a.trigger?.text].filter(Boolean); } }
  return all;
}

// ---------- chapter availability (data/availability.json) ----------
// A route says when its places become available: a chapter, plus the mission, tool or trigger that
// is still needed. Places without a route are Unknown, and Unknown stays visible by default.

/** Expands the file's routes into one tag per place id. */
export function availabilityById(data) {
  const out = new Map();
  for (const r of data?.routes || []) {
    const { pins, ...tag } = r;
    for (const id of pins || []) out.set(id, tag);
  }
  return out;
}

/** Which chapter filter a place falls under: '2', '3', ... , 'cond' (a route without a chapter) or 'unknown'. */
export function chapterKey(loc) {
  const a = loc?.avail;
  if (!a) return 'unknown';
  return Number.isFinite(a.chapter) ? String(a.chapter) : 'cond';
}

/** The chapter filters, in order: each chapter the data names, then conditional or edition, then Unknown. */
export function chapterFilters(data) {
  const chapters = [...new Set((data?.routes || []).map(r => r.chapter).filter(Number.isFinite))].sort((a, b) => a - b);
  return [...chapters.map(n => ({ id: String(n), name: `Chapter ${n}` })), { id: 'cond', name: 'Conditional', hint: 'A route with no chapter: a clue, collectible chain or edition' }, { id: 'unknown', name: 'Unknown', hint: 'No documented route yet' }];
}

/** Short label for lists: "Ch 2", "Ch 3", or the route's own label when it has no chapter. */
export function chapterShort(loc) {
  const a = loc?.avail;
  if (!a) return '';
  return Number.isFinite(a.chapter) ? (a.evidence === 'reported' ? `Reported from Ch ${a.chapter}` : `Ch ${a.chapter}`) : a.label;
}

export function slugify(s) {
  return String(s || 'place').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/['\u2019]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'place';
}

// Short, stable tag from a place id, used to tell apart places that share a name.
export function idTag(id) {
  let h = 2166136261;
  for (const ch of String(id)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36).slice(0, 5);
}

/** Page slugs for the static set: the name alone when it is unique, else name plus id tag. Stable as data grows. */
export function assignSlugs(places) {
  const byName = new Map();
  for (const l of places) { const s = slugify(l.title); byName.set(s, (byName.get(s) || 0) + 1); }
  const out = new Map();
  for (const l of places) { const s = slugify(l.title); out.set(l.id, byName.get(s) > 1 ? `${s}-${idTag(l.id)}` : s); }
  return out;
}

/** Orders stops so each next one is the nearest unvisited (a quick, decent driving order). */
export function routeOrder(stops) {
  if (stops.length < 3) return stops.slice();
  const left = stops.slice(1), out = [stops[0]];
  while (left.length) {
    const a = out[out.length - 1];
    let bi = 0, bd = Infinity;
    left.forEach((b, i) => { const d = (a.x - b.x) ** 2 + (a.y - b.y) ** 2; if (d < bd) { bd = d; bi = i; } });
    out.push(left.splice(bi, 1)[0]);
  }
  return out;
}
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const fmtDistance = m => m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`;
