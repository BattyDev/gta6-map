# AGENTS.md — gta6-map

For coding agents working in this repo. Agents *using* the live map should read `llms.txt` instead.

- Static GitHub Pages site, project page of `BattyDev/BattyDev.github.io`, served at battydev.com/gta6-map. **No build step.** Vanilla JS modules, Leaflet 1.9.4 vendored in `vendor/leaflet/`.
- This repository is public. Don't commit secrets or personal data.
- `js/state.js` is the link grammar and is pure (no DOM), shared by the page, `tools/screenshot.mjs` and `tests/`. **Links are a public API: only add parameters, never rename or change the meaning of one.** Same for location ids in `data/locations.json`. Update `llms.txt` when the grammar or `window.LeonidaMap` changes.
- Everything from a link or the data files is untrusted text: render it through `esc()` or `textContent`, never raw HTML.
- Bump the `?v=` query on `css/map.css` / `js/app.js` in `index.html` when you change them.
- Coordinates everywhere are GTA VI game metres (x east, y north); Leaflet gets `[y, x]` via `toLL`. The basemap and CRS come from `js/leonida-basemap.mjs` (GTADB Yanis v18 tiles, CC BY 4.0). Keep its attribution and the pin export's source credits on the map, in screenshot mode too.
- Places from `data/leonida-pins.json` are linked by their stable `id` (`p=<id>`); never rewrite ids in a refresh.
- Don't ship other Rockstar artwork, logos or map images unless the owner says they have the right to. Keep the "unofficial, not affiliated" notice.
- Check your work: `npm test`, then `npm run serve` and `node tools/screenshot.mjs --base http://localhost:8080/ ...` and look at the PNG.

## Plain pages and player reports (added 2026-12-11)
- `js/places.js` is shared by the map, `tools/build-pages.mjs`, the guide and the tests: place list, verification labels, which places get static pages (`STATIC_GROUPS`), slugs, route order. Change it there, not in copies.
- After any change under `data/`, run `node tools/build-pages.mjs` (and `--images` against a local server for new places). CI runs `--check`.
- Player reports live in `data/locations.json` with ids `player:<slug>-<issue>` and `verification: "player_report"`. `tools/accept-issue.mjs` treats the issue body as untrusted: keep it in env vars, validate, write only JSON.
- Search (`searchLocations` in `js/state.js`) uses near-miss matches only when nothing matches exactly.
- Map pictures (`place/*/map.jpg`) show tiles and pins only, never the Rockstar card art (screenshot mode opens no popups).
- Chapter tags live in `data/availability.json` (routes with pins, chapter, trigger, condition, evidence, source). Add car milestones (find / drive / register) only where the source says so; leave `chapter` null for clue, collectible or edition routes. Verify pin ids against `leonida-pins.json`; tests fail on unknown ids. Rebuild pages afterwards.
