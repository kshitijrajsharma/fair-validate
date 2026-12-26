import { VectorTile } from "@mapbox/vector-tile";
import type { Feature } from "geojson";
import { PbfReader } from "pbf";

import type { LabelClasses, Tile } from "./tiles";

export const LABEL_COLOR = "#d63f40";
const CLASS_COLORS = [
  "#d63f40",
  "#00e5ff",
  "#ffd60a",
  "#ffffff",
  "#ff8c00",
  "#ff3df5",
];

// Each class keeps its own colour; a tile whose classes share one moves the later class to the next free colour.
export function classColors(
  classes: LabelClasses,
  present: string[],
): Map<string, string> {
  const taken = new Set<number>();
  return new Map(
    present.map((value) => {
      let slot = classes.values.indexOf(value) % CLASS_COLORS.length;
      while (taken.has(slot) && taken.size < CLASS_COLORS.length)
        slot = (slot + 1) % CLASS_COLORS.length;
      taken.add(slot);
      return [value, CLASS_COLORS[slot]];
    }),
  );
}

export function labelFeatures(labels: ArrayBuffer, tile: Tile): Feature[] {
  return Object.values(new VectorTile(new PbfReader(labels)).layers).flatMap(
    (layer) =>
      Array.from({ length: layer.length }, (_, index) =>
        layer.feature(index).toGeoJSON(tile.x, tile.y, tile.z),
      ),
  );
}
