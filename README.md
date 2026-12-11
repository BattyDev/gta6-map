# Leonida Field Map

An unofficial community map for GTA VI, served at **https://battydev.com/gta6-map/**.

- **Spoiler-free by default.** The map opens empty. Visitors turn on the categories they want, or search for one thing. A link with `p=` shows just that place; add `cat=all` to show everything.
- **Quick tour.** [`#demo`](https://battydev.com/gta6-map/#demo), the **Tour** button or the D key flies through the main features in seven stops, then puts the map back.
- **Share exactly what you see.** The address bar always holds the view: position, zoom, filters, search and any pins you dropped. Find a cool car, click the spot, name it, and the link copies itself. Whoever opens it sees the same spot with your pin and note.
- **Made for AI agents too.** A plain link grammar, a `shot=1` screenshot mode, a `window.LeonidaMap` JS API and a screenshot script let an assistant answer "where is X?" with a picture and a link. See [`llms.txt`](llms.txt).
- **10,255 places** come from the GTA6Help export in [`data/leonida-pins.json`](data/leonida-pins.json): standout and contact cars, events, collectibles, stunts, shops, crime and landmarks. Vehicle and mod-shop cards come from [`data/leonida-vehicles.json`](data/leonida-vehicles.json). Popups show catalog images and gameplay views from [`data/leonida-media.json`](data/leonida-media.json) and [`data/leonida-gameplay-media.json`](data/leonida-gameplay-media.json), linked from their sources with credits; they load only when a card opens. Every place keeps its stable id, its source link and a label for how precise its position is.
- **Curated places** live in [`data/locations.json`](data/locations.json). Anyone can suggest one: the pin popup's **Submit** button opens a pre-filled GitHub issue.
- **My pins** are saved in your browser only.

Fan-made. Not affiliated with or endorsed by Rockstar Games or Take-Two Interactive.

## Run it locally

No build step: the files in the repo are the files that are served.

```sh
npm install          # only needed for the screenshot script (Playwright)
npm run serve        # http://localhost:8080
npm test             # link format + data checks
```

## Screenshots

```sh
node tools/screenshot.mjs --at 1946,649 --zoom 5 --pin "1946,649|Red sports car|vehicles|Behind the hotel" -o car.png
node tools/screenshot.mjs --select "game:standout-vehicles-1515dede" -o caracara.png
node tools/screenshot.mjs --url "https://battydev.com/gta6-map/#v=-3088,-6610,3" -o keys.png
```

Add `--base http://localhost:8080/` to shoot a local copy, `--ui` to keep the panels, `--size 1600x900` to change the frame. It uses Playwright's Chromium if installed, otherwise the machine's Chrome or Edge.

## The base map and coordinates

The base map is **GTADB's Yanis v18** community reconstruction of Leonida ([map.gtadb.org](https://map.gtadb.org), tiles CC BY 4.0), loaded by [`js/leonida-basemap.mjs`](js/leonida-basemap.mjs) from a pinned GitHub revision. To host the tiles yourself, copy them with the same `{z}/{z},{y},{x}.jpg` layout and set `tiles.root` in [`data/map.json`](data/map.json). It is a reconstruction, so expect small local differences from the shipped game.

Every coordinate (data, links, pins) is **GTA VI game-world metres**: `x` grows east, `y` grows north, matching the pin export. Leaflet gets `[y, x]`. Zoom runs 0 (whole state) to 7; zoom 5 is one screen pixel per metre.

The tiles carry their own legend and credits panel east of the playable area; the app covers it with sea colour (`TILE_PANEL_X` in `js/app.js`).

## Adding locations

Append to `data/locations.json`:

```json
{ "id": "vice-beach-red-coupe", "title": "Red coupe spawn", "category": "vehicles", "x": 1946, "y": 649,
  "region": "Ocean Beach, Vice Beach", "note": "Behind the diner, nights only", "tags": ["rare"], "source": "https://...", "verified": true, "added": "2026-12-11" }
```

`x` and `y` are game metres. Ids are kebab-case, unique and permanent: shared links point at them. `npm test` checks the file.

## Refreshing the exported data

`data/leonida-pins.json` and `data/leonida-vehicles.json` are snapshots (pins dated 7 December 2026). Regenerate them with the importers that produced them (`import-leonida.mjs`, `import-vehicles.mjs`) and copy the results here; keep the ids, because links use them.
