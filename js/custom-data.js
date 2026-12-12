// Character customization (data/leonida-customization.json): shared by the browse page
// (js/customize.js), the map's store and magazine cards (js/app.js), the page builder and the tests.
// Plain ES module with no DOM access.

export const TYPE_NAMES = {
  headwear: 'Headwear', tops: 'Tops', jackets: 'Jackets', bottoms: 'Bottoms', shorts: 'Shorts', 'one-pieces': 'One-pieces',
  sets: 'Sets', swimwear: 'Swimwear', shoes: 'Shoes', eyewear: 'Eyewear', jewelry: 'Jewelry', watches: 'Watches', masks: 'Masks',
  accessories: 'Accessories', other: 'Other gear', hair: 'Hair', 'facial-hair': 'Facial hair', 'hair-color': 'Hair color',
  makeup: 'Makeup', nails: 'Nails', tattoo: 'Tattoos', piercing: 'Piercings', grillz: 'Grillz',
};
export const TYPE_ORDER = Object.keys(TYPE_NAMES);
export const TYPE_ICONS = { // Bootstrap icon per type, for rows without a swatch
  headwear: 'bi-person-bounding-box', tops: 'bi-tag', jackets: 'bi-tag', bottoms: 'bi-tag', shorts: 'bi-tag', 'one-pieces': 'bi-tag', sets: 'bi-bag',
  swimwear: 'bi-water', shoes: 'bi-bootstrap-reboot', eyewear: 'bi-eyeglasses', jewelry: 'bi-gem', watches: 'bi-smartwatch', masks: 'bi-incognito',
  accessories: 'bi-bag', other: 'bi-shield', hair: 'bi-scissors', 'facial-hair': 'bi-scissors', 'hair-color': 'bi-palette', makeup: 'bi-brush',
  nails: 'bi-brush', tattoo: 'bi-vector-pen', piercing: 'bi-record-circle', grillz: 'bi-emoji-grin',
};
export const ACQ_NAMES = {
  store: 'Buy in a store or salon', magazine: 'Magazine unlock', wardrobe: 'Starts in the wardrobe', outfit: 'Part of an outfit',
  collectible: 'Collectible reward', mission: 'Mission reward', npc: 'Worn by NPCs only', pack: 'Edition or pack',
  chapter: 'Story progress', unknown: 'Unknown',
};
export const STORE_TYPES = { retail: 'Clothing and shops', hair: 'Salons and barbers', tattoos: 'Tattoo parlors' };
export const CHARACTERS = { jason: 'Jason', lucia: 'Lucia' };

/** What an offer's scope means, in words a player understands. */
export function scopeLabel(offer) {
  if (offer.scope === 'menu') return "On this shop's menu";
  if (offer.scope === 'catalog_store') return 'Listed for this store';
  return 'Branch stock varies'; // retailer: the catalog lists the chain; each branch may differ
}

/** "Reported: after Chapter 4", "Chapter 2", or null when the chapter is unknown. */
export function chapterText(rec) {
  if (!rec || !Number.isFinite(rec.chapter)) return null;
  const rel = rec.chapterRelation === 'after' ? 'After Chapter ' : 'Chapter ';
  return (rec.chapterStatus === 'reported' ? 'Reported: ' : '') + rel + rec.chapter;
}

/** An empty characters array means the source isn't character-specific: it matches either. */
export const forCharacter = (rec, who) => !who || !rec.characters?.length || rec.characters.includes(who);
export const charactersText = rec => (rec.characters?.length ? rec.characters.map(c => CHARACTERS[c] || c).join(' & ') : 'Either character');

/** Designs that share a name, type and characters are grouped; each shop-specific entry stays intact inside. */
export const groupKey = it => [it.type, it.name.toLowerCase(), (it.characters || []).slice().sort().join('+')].join('|');

/** Lookup tables over the whole file. Built once per page. */
export function indexCustomization(d) {
  const storeById = new Map(d.stores.map(s => [s.id, s]));
  const itemById = new Map(d.items.map(i => [i.id, i]));
  const magById = new Map(d.magazines.map(m => [m.id, m]));
  const magByPin = new Map(d.magazines.map(m => [m.mapPinId, m]));
  const storesByPin = new Map();
  for (const s of d.stores) for (const l of s.locations) { const a = storesByPin.get(l.mapPinId) || []; a.push(s); storesByPin.set(l.mapPinId, a); }
  const inventory = new Map(); // storeId -> [{ item, offer }]
  for (const it of d.items) for (const o of it.offers || []) { const a = inventory.get(o.storeId) || []; a.push({ item: it, offer: o }); inventory.set(o.storeId, a); }
  const groups = new Map(); // groupKey -> [item]
  for (const it of d.items) { const k = groupKey(it); const a = groups.get(k) || []; a.push(it); groups.set(k, a); }
  const magByItem = new Map();
  for (const m of d.magazines) for (const u of m.unlocks) for (const id of u.itemIds || []) magByItem.set(id, m);
  for (const it of d.items) if (it.magazineId && !magByItem.has(it.id)) magByItem.set(it.id, magById.get(it.magazineId));
  const notesByStore = new Map();
  for (const n of d.progressionNotes || []) { const a = notesByStore.get(n.storeId) || []; a.push(n); notesByStore.set(n.storeId, a); }
  return { data: d, storeById, itemById, magById, magByPin, storesByPin, inventory, groups, magByItem, notesByStore };
}

/** Where an item can be bought or applied: one row per offer, with the store's mapped branches. */
export function whereToGet(item, ix) {
  return (item.offers || []).map(o => {
    const store = ix.storeById.get(o.storeId);
    return store && { store, offer: o, scope: scopeLabel(o), price: Number.isFinite(o.price) ? o.price : null, locations: store.locations };
  }).filter(Boolean);
}

/** For a magazine: each unlock, and the shops of the right kind (hair or tattoos) where the look is applied afterwards. */
export function applyAfterScan(mag, ix) {
  return mag.unlocks.map(u => {
    const items = (u.itemIds || []).map(id => ix.itemById.get(id)).filter(Boolean);
    const shops = items.flatMap(it => whereToGet(it, ix).filter(w => w.store.type === mag.applyAt).map(w => ({ ...w, item: it })));
    return { unlock: u, items, shops };
  });
}

/** The small index the map loads at start: which pins are stores (with item counts by type) or magazine scans. */
export function pinIndex(d) {
  const ix = indexCustomization(d);
  const out = {};
  for (const [pin, stores] of ix.storesByPin) out[pin] = { stores: stores.map(s => {
    const counts = {}, scopes = new Set();
    for (const { item, offer } of ix.inventory.get(s.id) || []) { counts[item.type] = (counts[item.type] || 0) + 1; scopes.add(offer.scope); }
    return { id: s.id, name: s.name, type: s.type, ...(s.ultimateEdition ? { ultimate: true } : {}), scopes: [...scopes].sort(), counts };
  }) };
  for (const m of d.magazines) out[m.mapPinId] = { ...(out[m.mapPinId] || {}), magazine: { id: m.id, family: m.family, applyAt: m.applyAt, unlocks: m.unlocks.map(u => u.name), ...(m.prerequisite ? { prerequisite: m.prerequisite } : {}) } };
  return out;
}

/** Item filter used by the browse page and the tests. */
export function filterItems(items, f = {}) {
  const q = (f.q || '').trim().toLowerCase();
  return items.filter(it => forCharacter(it, f.char)
    && (!f.type || it.type === f.type)
    && (!f.acq || it.acquisition === f.acq)
    && (!f.zone || it.zone === f.zone)
    && (!f.store || (it.offers || []).some(o => o.storeId === f.store))
    && (!q || [it.name, it.brand, TYPE_NAMES[it.type], it.zone, ...(it.tags || [])].join(' ').toLowerCase().includes(q)));
}
