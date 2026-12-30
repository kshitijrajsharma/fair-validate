import L from "leaflet";

import type { View } from "./source";
import type { MapTile } from "./tiles";

/** The view of a square map that shows one tile and nothing around it. */
export function tileView({ z, x, y }: MapTile) {
  const corner = (column: number, row: number) =>
    L.CRS.EPSG3857.pointToLatLng(L.point(column * 256, row * 256), z);
  const center = corner(x + 0.5, y + 0.5);
  const limit = L.latLngBounds(corner(x, y + 1), corner(x + 1, y));
  return {
    limit,
    center,
    fit: (map: L.Map): View => ({
      center,
      zoom: z + Math.log2(map.getSize().x / 256),
      limit,
    }),
  };
}
