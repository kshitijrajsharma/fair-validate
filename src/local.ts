import { bbox } from "@turf/bbox";
import type { Feature } from "geojson";
import L from "leaflet";
import {
  FetchSource,
  FileSource,
  leafletRasterLayer,
  PMTiles,
  type RangeResponse,
  type Source as TileSource,
} from "pmtiles";

import { MissingError } from "./api";
import { icons } from "./icons";
import { givenAnswers, results } from "./local-format";
import { keepOffline, keepOnline, linkTo } from "./local-open";
import { footer } from "./local-link";
import {
  YES_NO,
  type Imagery,
  type Mode,
  type Offline,
  type Source,
} from "./source";
import {
  deleteLocalProject,
  getLocalProject,
  localAnswers,
  localProjects,
  putLocalAnswer,
  type LocalProject,
} from "./store";
import { unreachable, type LabelClasses, type Tile } from "./tiles";
import { megabytes } from "./ui";

const CLOSER_ZOOMS = 2;
const RECENT_TILES = 100;

// Features have no tile of their own; a square grid in file order places them in the done map.
function places({ features }: LocalProject): Tile[] {
  const columns = Math.ceil(Math.sqrt(features.features.length));
  return features.features.map((_, index) => ({
    id: index,
    index,
    z: 0,
    x: index % columns,
    y: Math.floor(index / columns),
  }));
}

function boundsOf(feature: Feature): L.LatLngBounds {
  const [west, south, east, north] = bbox(feature);
  return L.latLngBounds([south, west], [north, east]);
}

function offline(project: LocalProject): Offline {
  let kept = !!project.imagery;
  const size = project.imagerySize ?? 0;
  const of = size ? ` of ${megabytes(size)}` : "";
  return {
    isOn: () => kept,
    async label() {
      if (kept) return size ? `${megabytes(size)} saved` : "Saved";
      return `Save for offline${size ? ` (${megabytes(size)})` : ""}`;
    },
    async keep(_, onStep, signal) {
      if (kept) return undefined;
      await keepOffline(
        project,
        (loaded) =>
          onStep(`Saving ${megabytes(loaded)}${of}`, size && loaded / size),
        signal,
      );
      kept = true;
      return undefined;
    },
    async drop() {
      await keepOnline(project.id);
      kept = false;
    },
  };
}

// Keeps recent tiles, so zooming back to a view shows it at once.
class RecentTiles extends PMTiles {
  private recent = new Map<string, RangeResponse | undefined>();

  override async getZxy(z: number, x: number, y: number, signal?: AbortSignal) {
    const key = `${z}/${x}/${y}`;
    if (this.recent.has(key)) return this.recent.get(key);
    const tile = await super.getZxy(z, x, y, signal);
    this.recent.set(key, tile);
    if (this.recent.size > RECENT_TILES)
      this.recent.delete(this.recent.keys().next().value!);
    return tile;
  }
}

function tileSource({ id, imagery, imageryUrl }: LocalProject): TileSource {
  if (imagery) return new FileSource(new File([imagery], id));
  if (imageryUrl) return new FetchSource(imageryUrl);
  throw new MissingError("This project has no imagery.");
}

function classesOf(project: LocalProject): LabelClasses | undefined {
  const property = project.class_column;
  if (!property) return undefined;
  const values = project.features.features.map(
    (feature) => feature.properties?.[property],
  );
  return {
    property,
    values: [
      ...new Set(values.filter((value) => value != null).map(String)),
    ].sort(),
  };
}

async function imagery(project: LocalProject): Promise<Imagery> {
  const archive = new RecentTiles(tileSource(project));
  const header = await archive.getHeader().catch((error: unknown) => {
    if (!(error instanceof Error)) throw error;
    throw new Error(
      unreachable(error)
        ? "The imagery could not be read. Connect to the internet, or turn on Save for offline while you are online."
        : `The imagery could not be read: ${error.message}`,
    );
  });
  const zooms = {
    minZoom: header.minZoom,
    maxZoom: header.maxZoom + CLOSER_ZOOMS,
  };
  let drawn = false;
  return {
    options: { ...zooms, zoomSnap: 0 },
    tall: true,
    classes: classesOf(project),
    async load(tile) {
      if (project.imagery) return "saved";
      const { x, y } = L.CRS.EPSG3857.latLngToPoint(
        boundsOf(project.features.features[tile.index]).getCenter(),
        header.maxZoom,
      );
      try {
        await archive.getZxy(
          header.maxZoom,
          Math.floor(x / 256),
          Math.floor(y / 256),
        );
        return "saved";
      } catch (error) {
        if (!unreachable(error)) throw error;
        return "offline";
      }
    },
    async read(tile) {
      const feature = project.features.features[tile.index];
      const bounds = boundsOf(feature);
      const around = (corner: L.LatLng) => corner.toBounds(project.margin * 2);
      const view = around(bounds.getSouthWest()).extend(
        around(bounds.getNorthEast()),
      );
      return {
        features: [feature],
        place(map) {
          if (!drawn)
            leafletRasterLayer(archive, {
              ...zooms,
              maxNativeZoom: header.maxZoom,
            }).addTo(map);
          drawn = true;
          return {
            center: bounds.getCenter(),
            // The margin box fills the frame unless that would cut the feature.
            zoom: Math.min(
              Math.ceil(map.getBoundsZoom(view, true) - 0.005),
              Math.floor(map.getBoundsZoom(bounds.pad(0.1)) + 0.005),
            ),
          };
        },
      };
    },
  };
}

function source(project: LocalProject): Source {
  const { id, title, question, description, answers = YES_NO } = project;
  return {
    id,
    href: `#/local/${id}`,
    icon: icons.category,
    title,
    question,
    answers,
    description,
    noun: "feature",
    finished: false,
    contributors: 1,
    shared: false,
    // Projects saved before these settings existed have neither.
    swipe: project.swipe ?? true,
    zoom: project.zoom ?? true,
    prefetch: 0,
    note: "Answers are saved only in this browser. Download the results to keep a copy.",
    offline: project.imageryUrl ? offline(project) : undefined,
    async progress() {
      const mine = givenAnswers(project, await localAnswers(id));
      return {
        list: places(project),
        bits: new Uint8Array(),
        mine,
        done: mine.length,
      };
    },
    order: (list) => list,
    savedOffline: async () => !!project.imagery,
    answer: async (tile, choice) => {
      await putLocalAnswer(id, {
        index: tile.index,
        answer: answers[choice],
        at: Date.now(),
      });
    },
    imagery: () => imagery(project),
    results: async () => ({
      url: URL.createObjectURL(
        new Blob([JSON.stringify(results(project, await localAnswers(id)))], {
          type: "application/geo+json",
        }),
      ),
      name: `${title.replace(/[^\p{L}\p{N}]+/gu, "-")}-results.geojson`,
    }),
    remove: () => deleteLocalProject(id),
  };
}

export const local: Mode = {
  name: "local",
  about:
    "Check your own map data against your own imagery. Your answers stay on this device.",
  empty: `<a class="secondary-button" href="${linkTo(new URL(`${import.meta.env.BASE_URL}example/potholes.yaml`, location.origin).href)}">Try an example</a>`,
  footer,
  list: async () => (await localProjects()).map(source),
  async open(id) {
    const project = await getLocalProject(id);
    if (!project)
      throw new MissingError("This project is not saved on this device.");
    return source(project);
  },
};
