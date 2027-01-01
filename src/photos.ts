import L from "leaflet";
import type { PMTiles } from "pmtiles";

import type { Imagery } from "./source";
import { unreachable, type Tile } from "./tiles";

// The build stores photo n as tile n of this zoom's first row (cli/src/fair_validate/photos.py).
const PHOTO_ZOOM = 20;
const SMALLEST_ZOOM = -10;

/** Shows each photo whole, on a flat map measured in the photo's own pixels. */
export function photos(archive: PMTiles): Imagery {
  const get = ({ index }: Tile) => archive.getZxy(PHOTO_ZOOM, index, 0);
  let overlay: L.ImageOverlay | undefined;
  return {
    options: { crs: L.CRS.Simple, zoomSnap: 0, minZoom: SMALLEST_ZOOM },
    tall: true,
    async load(tile) {
      try {
        return (await get(tile)) ? "saved" : "absent";
      } catch (error) {
        if (!unreachable(error)) throw error;
        return "offline";
      }
    },
    async read(tile) {
      const file = await get(tile);
      if (!file) throw new Error("This photo is missing from the imagery file");
      const photo = new Blob([file.data], { type: "image/webp" });
      const bitmap = await createImageBitmap(photo);
      const limit = L.latLngBounds([
        [0, 0],
        [bitmap.height, bitmap.width],
      ]);
      bitmap.close();
      return {
        features: [],
        place(map) {
          const url = URL.createObjectURL(photo);
          overlay?.remove();
          overlay = L.imageOverlay(url, limit)
            .on("remove", () => URL.revokeObjectURL(url))
            .addTo(map);
          return {
            center: limit.getCenter(),
            zoom: map.getBoundsZoom(limit),
            limit,
          };
        },
      };
    },
  };
}
