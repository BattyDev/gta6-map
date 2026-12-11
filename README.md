# Leonida Field Map

An unofficial community map for GTA VI, served at **https://battydev.com/gta6-map/**.

- **Share exactly what you see.** The address bar always holds the view: position, zoom, filters, search and any pins you dropped. Find a cool car, click the spot, name it, and the link copies itself. Whoever opens it sees the same spot with your pin and note.
- **Made for AI agents too.** A plain link grammar, a `shot=1` screenshot mode, a `window.LeonidaMap` JS API and a screenshot script let an assistant answer "where is X?" with a picture and a link. See [`llms.txt`](llms.txt).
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
node tools/screenshot.mjs --at 5650,5900 --zoom 0 --pin "5650,5900|Red sports car|vehicles|Behind the diner" -o car.png
node tools/screenshot.mjs --select <location-id> -o spot.png
node tools/screenshot.mjs --url "https://battydev.com/gta6-map/#v=4300,7450,-1" -o keys.png
```

Add `--base http://localhost:8080/` to shoot a local copy, `--ui` to keep the panels, `--size 1600x900` to change the frame. It uses Playwright's Chromium if installed, otherwise the machine's Chrome or Edge.

## The base map

`assets/placeholder-map.svg` is a stand-in landmass so everything can be built and tested now. To use a real map, put the image in `assets/`, then set `image`, `width` and `height` in [`data/map.json`](data/map.json) (or `tiles` with a `{z}/{x}/{y}` template for a big tiled map), set `placeholder` to `false`, and move the region labels. Only use imagery you have the right to publish. Coordinates are in base-image pixels, so locations added against the placeholder must be re-placed after the swap.

## Adding locations

Append to `data/locations.json`:

```json
{ "id": "vice-beach-red-coupe", "title": "Red coupe spawn", "category": "vehicles", "x": 5650, "y": 5900,
  "region": "Vice City", "note": "Behind the diner, nights only", "tags": ["rare"], "source": "https://...", "verified": true, "added": "2026-12-11" }
```

Ids are kebab-case, unique and permanent: shared links point at them. `npm test` checks the file.
