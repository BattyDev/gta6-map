// Photos of styles, magazines, watches and cards (data/leonida-customization-media.json).
// One rule decides what may load inline, here and nowhere else. Plain ES module: the builder, the
// browse page, the map and the tests share it.

/** Inline only when there is an image file and its source clearly allows embedding, with a policy to point at. */
export const canEmbed = (img, src) => !!(img?.imageUrl && (img.type || 'image') === 'image' && src?.embed === 'allowed' && src.policyUrl);

/**
 * The smaller file a page downloads: the records it needs, with an image address kept only when it
 * may be shown inline. part: 'styles' (items and magazines) or 'pins' (watches and cards on the map).
 */
export function slimMedia(m, part) {
  const images = [], at = new Map(), used = new Set();
  // Pages that hold many photos: the reader has to look for the right one there, so the link says so.
  const perPage = {}; for (const i of Object.values(m.images)) perPage[i.sourceUrl] = (perPage[i.sourceUrl] || 0) + 1;
  const ref = id => {
    if (!at.has(id)) {
      const i = m.images[id]; if (!i) throw new Error('media: unknown image ' + id);
      used.add(i.source); at.set(id, images.length);
      images.push({ page: i.sourceUrl, source: i.source, alt: i.alt, ...(canEmbed(i, m.sources[i.source]) ? { imageUrl: i.imageUrl } : {}),
        ...(i.type && i.type !== 'image' ? { type: i.type } : {}), ...(perPage[i.sourceUrl] > 2 ? { gallery: true } : {}), ...(i.match === 'variant' ? { variant: true } : {}), ...(i.note ? { note: i.note } : {}) });
    }
    return at.get(id);
  };
  const refs = o => Object.fromEntries(Object.entries(o).map(([k, ids]) => [k, ids.map(ref)]));
  const body = part === 'pins' ? { pins: refs(m.pins) } : { items: refs(m.items), magazines: Object.fromEntries(Object.entries(m.magazines).map(([k, v]) => [k, refs(v)])) };
  return { asOf: m.asOf, sources: Object.fromEntries([...used].sort().map(k => [k, m.sources[k]])), images, ...body };
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const web = u => (/^https?:\/\//i.test(String(u || '')) ? u : '');
// Credits are plain text that may end in a web address; show it as a link.
const creditHtml = t => esc(t).replace(/;?\s*(https?:\/\/[^\s;]+)/g, (_, u) => ` (<a href="${u}" target="_blank" rel="noopener noreferrer">${u.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]}</a>)`);
const viewOriginal = page => `<a class="photo-link" href="${esc(page)}" target="_blank" rel="noopener noreferrer"><i class="bi bi-camera" aria-hidden="true"></i> View original</a>`;

/** Photos for one record, in the file's order: the picture where allowed, otherwise a credited link to its page. */
export function photosHtml(slim, refs) {
  return (refs || []).map(n => slim.images[n]).filter(i => i && web(i.page)).map(i => {
    const src = slim.sources[i.source] || {};
    const pic = canEmbed(i, src) && web(i.imageUrl)
      ? `<img src="${esc(i.imageUrl)}" alt="${esc(i.alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-photo>` : '';
    return `<figure class="photo">${pic}<figcaption>${i.variant ? '<b class="photo-variant">Different version</b> ' : ''}<b>${esc(i.alt)}</b>
      ${i.note ? `<small class="photo-note">${esc(i.note)}</small>` : ''}${viewOriginal(i.page)}${i.gallery ? '<small class="photo-note">Opens a gallery of many looks. Search for this name there.</small>' : ''}<small>${esc(src.name || '')}. Credit: ${creditHtml(src.credit || src.name || '')}</small></figcaption></figure>`;
  }).join('');
}

/** An approved picture that fails to load is removed; its "View original" link is already beside it. */
export function dropBrokenPhotos(root) {
  root.addEventListener('error', e => { if (e.target.matches?.('img[data-photo]')) e.target.remove(); }, true);
}
