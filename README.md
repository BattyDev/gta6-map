# Leonida Field Map

An unofficial community map for GTA VI, served at **https://battydev.com/gta6-map/**.

- **Spoiler-free by default.** The map opens empty. Visitors turn on the categories they want, or search for one thing. A link with `p=` shows just that place; add `cat=all` to show everything.
- **Plain pages for cars.** Every standout and contact car, mod shop, Pay 'n' Spray, car wash, car meet and rare animal has its own page under [`place/`](https://battydev.com/gta6-map/place/) with its facts, sources and a map picture, plus small JSON lookup files in [`data/lookup/`](data/lookup/index.json). Search engines and chatbots that don't run JavaScript can read them.
- **Printable guides and routes.** [`guide/`](https://battydev.com/gta6-map/guide/?set=vehicles&route=1) turns any set of those places into a list or a nearest-next route you can print or save as a PDF. The map's place list has a **Make a guide** button.
- **Player reports.** "Submit" on a dropped pin opens a pre-filled issue. Label it `accepted` and a GitHub Action adds it to the map as a player report with its own page. Every card also has a **Wrong spot?** link for fixes.
- **Chapter availability.** Cards say when a place's documented route opens (for example "Chapter 2 · Moses's request") and what it still needs, with the source and how sure it is. The legend's "Available from" filter narrows by chapter; Unknown stays on by default. The data is `data/availability.json`.
- **Customization.** [`customize/`](https://battydev.com/gta6-map/customize/) browses Story Mode clothes, hair, makeup, tattoos and more for Jason and Lucia in three views: Items, Stores and Magazine Styles. Filter by character, type, store, how it unlocks and tattoo body area. An item lists where to buy or apply it (chain listings say "Branch stock varies"), and each location opens its pin. Store pins on the map list their inventory by type, and magazine pins show what the scan unlocks and where to apply it. Every view, filter and open item is a shareable link. Data: `data/leonida-customization.json`; sources in `data/CUSTOMIZATION-CREDITS.md` and the credits dialog.
- **Browse pages.** [`browse/`](https://battydev.com/gta6-map/browse/) lists every place by category and kind as plain pages, each place linking to the map, each kind with a "Show all on the map" link. Built by `tools/build-pages.mjs`.
- **Guides.** [`guides/`](https://battydev.com/gta6-map/guides/) has short how-to guides (getting started, free cars, magazines, cards, treasures, 100%) with a source on every step and checklists that open each spot on the map. Ticks are saved in the browser. Edit `data/guides.json`, then run `node tools/build-pages.mjs`.
- **Quick tour.** [`#demo`](https://battydev.com/gta6-map/#demo), the **Tour** button or the D key flies through the main features in ten stops, including Styles, Lists and Guides, then puts the map back.
- **Share exactly what you see.** The address bar always holds the view: position, zoom, filters, search and any pins you dropped. Find a cool car, double-click (or double-tap) the spot, name it, and the link copies itself. Whoever opens it sees the same spot with your pin and note.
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

## Plain pages, pictures and checks

```sh
node tools/build-pages.mjs            # rebuild place/, data/lookup/ and sitemap.xml from the data
npm run serve & node tools/build-pages.mjs --images   # capture map pictures for new places (--force: all)
node tools/build-pages.mjs --check    # CI: fails if the pages are out of date
node tools/smoke.mjs                  # the map, a place link, a place page and a guide in a real browser
node tools/check-links.mjs            # the inline pictures and basemap tiles still load (weekly in CI)
```

Rebuild the pages whenever `data/` changes; CI fails otherwise. Workflows in `.github/workflows/`: `ci.yml` (tests, page check, browser smoke test), `links.yml` (Mondays; opens a `broken-links` issue), `accept-location.yml` (turns an issue labelled `location` + `accepted` into a player report).

## Adding locations

Append to `data/locations.json`:

```json
{ "id": "vice-beach-red-coupe", "title": "Red coupe spawn", "category": "vehicles", "x": 1946, "y": 649,
  "region": "Ocean Beach, Vice Beach", "note": "Behind the diner, nights only", "tags": ["rare"], "source": "https://...", "verified": true, "added": "2026-12-11" }
```

`x` and `y` are game metres. Ids are kebab-case, unique and permanent: shared links point at them. `npm test` checks the file.

## Refreshing the exported data

`data/leonida-pins.json` and `data/leonida-vehicles.json` are snapshots (pins dated 7 December 2026). Regenerate them with the importers that produced them (`import-leonida.mjs`, `import-vehicles.mjs`) and copy the results here; keep the ids, because links use them.
