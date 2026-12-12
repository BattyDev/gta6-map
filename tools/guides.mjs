// Turns data/guides.json into guides/index.html and guides/<id>/index.html (called by build-pages.mjs).
// Checklists come from the map's own pins, so every row opens a pin. js/guides.js saves the ticks on the device.
export function guidePages({ data, pins, categories, magazines, esc, SITE, foot }) {
  const out = new Map(), pinById = new Map(pins.map(p => [p.id, p]));
  const cites = keys => (keys || []).map(k => { const s = data.sources[k]; if (!s) throw new Error('guides.json: unknown source ' + k); return `<a href="${esc(s[1])}" rel="noopener">${esc(s[0])}</a>`; }).join(' · ');
  const mapUrl = id => `../../#p=${esc(id)}`;
  const page = (depth, path, title, desc, crumb, body, script = '') => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | GTA VI guide | Leonida Field Map</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${SITE}${path}">
<meta property="og:title" content="${esc(title)} | GTA VI guide">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${SITE}${path}">
<meta property="og:image" content="${SITE}assets/social.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="${'../'.repeat(depth)}css/place.css">
</head>
<body>
<nav class="crumbs"><a href="${'../'.repeat(depth)}">Leonida Field Map</a> / ${crumb}</nav>
<main>
${body}
</main>
${foot(depth)}${script}
</body>
</html>
`;

  function checklist(g) {
    const c = g.checklist; if (!c) return '';
    let rows;
    if (c.magazines) {
      rows = magazines.map(m => ({ id: m.mapPinId, name: m.unlocks.map(u => u.name).join(' & '), where: m.hint, more: `../../customize/?view=magazines&amp;mag=${esc(m.id)}`, group: m.applyAt === 'hair' ? 'Hair and makeup' : 'Tattoos' }));
    } else {
      const re = c.name ? new RegExp(c.name) : null;
      rows = pins.filter(p => c.cats.includes(p.category) && (!re || re.test(p.name))).map(p => ({ id: p.id, name: re ? p.name.replace(re, '') : p.name, where: p.near || p.area || '' }));
    }
    if (!rows.length) throw new Error(`guides.json: ${g.id} has an empty checklist`);
    // Pins that share one name (the murals) are told apart by their area.
    const same = rows.reduce((m, r) => m.set(r.name, (m.get(r.name) || 0) + 1), new Map());
    if ([...same.values()].some(n => n > 1)) { let i = 0; rows = rows.map(r => (same.get(r.name) > 1 ? { ...r, name: `${r.name} ${++i}` } : r)); }
    const groups = new Map();
    for (const r of rows) { if (!groups.has(r.group || '')) groups.set(r.group || '', []); groups.get(r.group || '').push(r); }
    return `<section class="checklist" data-guide="${esc(g.id)}" data-need="${c.need || rows.length}"><h2>${esc(c.title)} <small class="tally">${rows.length}</small></h2>
${[...groups].map(([name, list]) => `${name ? `<h3>${esc(name)}</h3>` : ''}<ul class="checks">${list.map(r => `<li><label><input type="checkbox" value="${esc(r.id)}"> <span><b>${esc(r.name)}</b>${r.where ? `<small>${esc(r.where)}</small>` : ''}</span></label><span class="go"><a href="${mapUrl(r.id)}">Map</a>${r.more ? ` <a href="${r.more}">Details</a>` : ''}</span></li>`).join('\n')}</ul>`).join('\n')}
<p class="credit noprint">Ticks are saved in this browser only. <button type="button" class="btn" data-clear hidden>Clear ticks</button></p></section>`;
  }

  for (const g of data.guides) {
    const steps = g.steps.map(s => {
      const pinLinks = (s.pins || []).map(id => { const p = pinById.get(id); if (!p) throw new Error('guides.json: unknown pin ' + id); return `<a href="${mapUrl(id)}">${esc(p.name)} on the map</a>`; });
      const links = [...pinLinks, ...(s.browse || []).map(([t, b]) => `<a href="../../browse/${esc(b)}/">${esc(t)}</a>`), ...(s.links || []).map(([t, u]) => `<a href="../../${esc(u)}">${esc(t)}</a>`)];
      return `<li><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p>${links.length ? `<p>${links.join(' · ')}</p>` : ''}<p class="credit">${s.src.length > 1 ? 'Sources' : 'Source'}: ${cites(s.src)}</p></li>`;
    }).join('\n');
    const sets = g.sets ? `<section><h2>The sets</h2><ul class="index">${categories.filter(c => c.id.startsWith(g.sets)).sort((a, b) => a.name.localeCompare(b.name)).map(c => `<li><a href="../../browse/collectibles/${esc(c.id)}/">${esc(c.name)}</a> <small>${c.count} pins</small></li>`).join('')}</ul></section>` : '';
    const t = g.table;
    const table = t ? `<section><h2>Collectibles</h2><table><thead><tr>${t.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${t.rows.map(([a, b, c, u]) => `<tr><td>${u ? `<a href="../../${esc(u)}">${esc(a)}</a>` : esc(a)}</td><td>${esc(b)}</td><td>${esc(c)}</td></tr>`).join('')}</tbody></table><p class="credit">${esc(t.note)} Sources: ${cites(t.src)}</p></section>` : '';
    out.set(`guides/${g.id}/index.html`, page(2, `guides/${g.id}/`, g.title, g.summary, `<a href="../">Guides</a> / ${esc(g.title)}`,
      `<h1>${esc(g.title)}</h1>
<p class="kind">${esc(g.summary)}</p>
<p><b>When:</b> ${esc(g.when)}</p>
<ol class="steps">${steps}</ol>
${sets}${table}${checklist(g)}
<p class="credit">Written from the sources linked above, last updated ${esc(data.updated)}. See something wrong? <a href="https://github.com/BattyDev/gta6-map/issues" rel="noopener">Tell us on GitHub</a>.</p>`,
      g.checklist ? '\n<script type="module" src="../../js/guides.js?v=1"></script>' : ''));
  }

  const groups = [...new Set(data.guides.map(g => g.group))];
  out.set('guides/index.html', page(1, 'guides/', 'Guides', 'Short GTA VI guides for cars, collectibles and getting started, with checklists that link to the map.', 'Guides',
    `<h1>Guides</h1>
<p class="kind">Short guides with sources, and checklists that open each spot on the map. They contain spoilers.</p>
${groups.map(n => `<section><h2>${esc(n)}</h2><ul class="guides">${data.guides.filter(g => g.group === n).map(g => `<li><a href="${g.id}/"><b>${esc(g.title)}</b></a><span>${esc(g.summary)}</span><small>${esc(g.when)}</small></li>`).join('')}</ul></section>`).join('\n')}
<section><h2>Make your own</h2><p>Pick car places, put them in route order and print them with the <a href="../guide/">route maker</a>.</p></section>`));
  return out;
}
