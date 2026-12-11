// GTADB Yanis v18. Source tiles use row/column filenames and game-world metres.
export const tileRoot = 'https://raw.githubusercontent.com/rolux/gtadb.org/2e9e194b497d7a1a7da4f2288c1065dc0b913e80/maps/tiles/6/yanis%2C18';
export const gameBounds = [[-8200, -10400], [10400, 3200]];
export const oceanColor = '#2c67a4';

// Two corners in [column, row] order, inclusive, in the original GTADB grid.
const sourceRanges = [
  [[0, 0], [3, 3]],
  [[1, 1], [6, 6]],
  [[2, 2], [12, 12]],
  [[5, 5], [25, 24]],
  [[10, 10], [51, 49]],
  [[21, 21], [103, 99]],
];
const transparentTile = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const attribution = 'GTA VI Map Tiles (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>) — <a href="https://map.gtadb.org/">map.gtadb.org</a> · GTADB.ORG and contributors · YANIS v18';

export function makeLeonidaCRS(L) {
  // Zoom 0 has 4 × 256 pixels across 32,768 metres, with (0, 0) at pixel (512, 512).
  return L.Util.extend({}, L.CRS.Simple, {
    transformation: new L.Transformation(1 / 32, 512, -1 / 32, 512),
  });
}

export function makeLeonidaTileLayer(L, { root = tileRoot } = {}) {
  const YanisTileLayer = L.TileLayer.extend({
    getTileUrl(coords) {
      const { x, y, z } = coords;
      const range = sourceRanges[z];
      if (!range) return transparentTile;
      const [[west, north], [east, south]] = range;
      if (x < west || x > east || y < north || y > south) return transparentTile;
      return L.TileLayer.prototype.getTileUrl.call(this, coords);
    },
  });

  return new YanisTileLayer(`${root.replace(/\/+$/, '')}/{z}/{z},{y},{x}.jpg`, {
    tileSize: 256,
    minNativeZoom: 0,
    maxNativeZoom: 5,
    minZoom: 0,
    maxZoom: 7,
    noWrap: true,
    bounds: [[-16384, -16384], [16384, 16384]],
    errorTileUrl: transparentTile,
    attribution,
  });
}
