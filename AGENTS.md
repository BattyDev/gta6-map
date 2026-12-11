# AGENTS.md — gta6-map

For coding agents working in this repo. Agents *using* the live map should read `llms.txt` instead.

- Static GitHub Pages site, project page of `BattyDev/BattyDev.github.io`, served at battydev.com/gta6-map. **No build step.** Vanilla JS modules, Leaflet 1.9.4 vendored in `vendor/leaflet/`.
- This repository is public. Don't commit secrets or personal data.
- `js/state.js` is the link grammar and is pure (no DOM), shared by the page, `tools/screenshot.mjs` and `tests/`. **Links are a public API: only add parameters, never rename or change the meaning of one.** Same for location ids in `data/locations.json`. Update `llms.txt` when the grammar or `window.LeonidaMap` changes.
- Everything from a link or the data files is untrusted text: render it through `esc()` or `textContent`, never raw HTML.
- Bump the `?v=` query on `css/map.css` / `js/app.js` in `index.html` when you change them.
- Don't ship Rockstar artwork, logos or map images unless the owner says they have the right to. Keep the "unofficial, not affiliated" notice.
- Check your work: `npm test`, then `npm run serve` and `node tools/screenshot.mjs --base http://localhost:8080/ ...` and look at the PNG.
