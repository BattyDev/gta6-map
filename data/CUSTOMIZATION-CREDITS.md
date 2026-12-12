# Leonida map credits

## Basemap and pin data

Display the tile credit in Leaflet's attribution control and make these data credits reachable from the map, including on mobile.

| Material | Credit and scope |
|---|---|
| Basemap | GTA VI Map Tiles, YANIS v18, © 2025–2026 GTADB.ORG and contributors, CC BY 4.0. The Leaflet adapter uses the published JPEGs at the pinned revision and supplies a coordinate transform. The tile images are used as published. If the app changes the imagery, describe that change in its credits. [GTADB](https://map.gtadb.org/) · [Repository license](https://github.com/rolux/gtadb.org/blob/2e9e194b497d7a1a7da4f2288c1065dc0b913e80/LICENSE-DATA) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Pins | Map data by GTA6Help, with location data by jeanropke's GTAVIMap and GTA VI Landmarks Data by GTADB.ORG and contributors. Our export restructured the feed into an app schema and retained the per-pin source and coordinate evidence. GTA6Help's own fields and GTADB's landmark data are CC BY 4.0. GTAVIMap permits reuse of its collected data subject to the game owners' rights. [GTA6Help licensing](https://gta6help.com/map/data/#sources-licences-and-credit) · [GTAVIMap reuse terms](https://jeanropke.github.io/GTAVIMap/) · [GTADB](https://map.gtadb.org/) |

## Vehicles and shop data

- Credit **LeonidaPedia** for the decoded vehicle-menu data and versioned source archive. The vehicle export selects names, classes and menu ratings, then joins them to the map by stable IDs and documented aliases. [Vehicle dataset](https://leonidapedia.wiki/downloads/game-data) · [Versioned archive](https://leonidapedia.wiki/media/downloads/data/vehicles-af50256f60.zip)
- Credit **Guías GTA 6** and **NiaMeowDB** for shop specialties and observed upgrade menus. Retain each observation's `sourceUrl` and, where available, the original video link. **GTA 6 Cars** provides the external parts finder rather than an imported parts catalog. [Guías GTA 6 shop guide](https://guiasgta6.com/en/vehicles/car-customization-garages-gta-6/) · [NiaMeowDB menu observations](https://meowdb.com/gta6/mod-shops) · [GTA 6 Cars parts finder](https://gta6cars.pro/mod-shops)
- Keep the linked guide or capture on individual vehicle facts and Willie’s livery examples. `leonida-vehicles.json` retains `sourceUrl` and `mediaUrl` where supplied, and records the overall guide sources in `sources`. [Rockstar Ultimate Edition](https://www.rockstargames.com/VI/add-ons/ultimate-edition) · [The Games Wiki Willie’s guide](https://thegameswiki.com/gta6/wiki/one-eyed-willies-auto-shop)

## Character customization

- **GTA6Help** supplies the factual catalog rows, appearance menus, retailer relationships, and the source store map. The project normalizes fields, matches stores to existing map pins, and links back to source item pages for previews. The CC BY license documented for the GTA6Help map export applies to the fields covered by that export. [Catalog and store map](https://gta6help.com/clothing/) · [Map export license](https://gta6help.com/map/data/#sources-licences-and-credit) · [GTA6Help terms](https://gta6help.com/terms/)
- **GTA 6 Fits** supplies magazine names, unlocks, and reported prices. **The Games Wiki** and **Rota Leonida** were used to check locations. **Push Square** documents the scan and apply workflow. Magazine hints are paraphrased and joined to the project’s existing pins. [GTA 6 Fits](https://gtafits.com/guides/gta-6-magazine-locations) · [The Games Wiki](https://thegameswiki.com/gta6/wiki/magazine-styles) · [Rota Leonida](https://rotaleonida.com/en/collection/tattoos) · [Push Square](https://www.pushsquare.com/guides/gta-6-magazine-style-locations)
- **Rockstar Games** documents edition bonuses. **PC Gamer** and **NiaMeowDB** supply the chapter observations in the dataset. [Rockstar Games](https://www.rockstargames.com/VI/editions/ultimate-edition) · [PC Gamer](https://www.pcgamer.com/games/grand-theft-auto/gta-6-ultimate-edition-bonuses/) · [NiaMeowDB](https://meowdb.com/gta6/tattoos)

## Images and video

Credit **Rockstar Games** for the GTA VI game imagery. For catalog images, credit **LeonidaPedia** as the publisher and use the item’s `sourceUrl`. For map screenshots, credit **GTA6Help** as the publisher and link the source pin. For gameplay images and clips, show the recorder or publisher in the record’s `credit` field and retain its `sourceUrl`. The exported media files are URL indexes. The CC BY map-data licenses do not grant permission to republish the game imagery. Where reuse or embedding rights are unclear, open the original source page. [LeonidaPedia vehicle gallery](https://leonidapedia.wiki/vehicles/) · [GTA6Help screenshot rights](https://gta6help.com/map/data/#sources-licences-and-credit)
