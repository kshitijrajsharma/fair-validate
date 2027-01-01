import { bbox } from "@turf/bbox";
import type { Feature, Geometry } from "geojson";
import L from "leaflet";
import {
  FetchSource,
  FileSource,
  leafletRasterLayer,
  PMTiles,
  type RangeResponse,
  type Source as TileSource,
} from "pmtiles";

import { guestId, MissingError, seedFor } from "./api";
import { icons } from "./icons";
import { givenAnswers, mapTile, results, suggestions } from "./local-format";
import { keepOffline, keepOnline, linkTo } from "./local-open";
import { footer } from "./local-link";
import { photos } from "./photos";
import { localSlug } from "./send";
import {
  combine,
  keepShared,
  readShared,
  refuses,
  type ReadFailure,
} from "./share";
import {
  YES_NO,
  type Imagery,
  type Mode,
  type Offline,
  type Source,
  type View,
} from "./source";
import {
  deleteLocalProject,
  getLocalProject,
  getShared,
  getTile,
  localAnswers,
  localProjects,
  putLocalAnswer,
  putTile,
  type LocalProject,
  type SharedAnswer,
  type SharedCopy,
} from "./store";
import { answered, onSync } from "./sync";
import { tileView } from "./tile-view";
import {
  countProgress,
  saveIfRoom,
  tileOrder,
  unreachable,
  type LabelClasses,
  type MapTile,
  type Tile,
} from "./tiles";
import { megabytes } from "./ui";

const CLOSER_ZOOMS = 2;
const RECENT_TILES = 100;
const ITEMS_AHEAD = 5;
const READ_TIMEOUT_MS = 10_000;
// Each save is a commit, and Hugging Face limits commits, so more answers go together.
const SHARE_AFTER_ANSWERS = 20;
const SHARE_AFTER_MS = 60_000;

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

// Keeps recent tiles in memory, so zooming back to a view shows it at once, and with a folder all tiles on the device.
class KeptTiles extends PMTiles {
  private recent = new Map<string, RangeResponse | undefined>();

  constructor(
    source: TileSource,
    private readonly folder?: string,
  ) {
    super(source);
  }

  override async getZxy(z: number, x: number, y: number, signal?: AbortSignal) {
    const key = `${z}/${x}/${y}`;
    if (this.recent.has(key)) return this.recent.get(key);
    const path = this.folder && `${this.folder}/${key}`;
    const data = path && (await getTile(path));
    const tile = data ? { data } : await super.getZxy(z, x, y, signal);
    if (path && tile && !data) await saveIfRoom(putTile(path, tile.data));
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
  const property = project.color_by;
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
  const { imagery: saved, imageryVersion } = project;
  const byTile = project.review_by === "tile";
  // Without a version, a rebuilt imagery file could not be told from the kept tiles.
  const archive = new KeptTiles(
    tileSource(project),
    !saved && imageryVersion ? project.id : undefined,
  );
  const header = await archive.getHeader().catch((error: unknown) => {
    if (!(error instanceof Error)) throw error;
    throw new Error(
      unreachable(error)
        ? "The imagery could not be read. Connect to the internet, or turn on Save for offline while you are online."
        : `The imagery could not be read: ${error.message}`,
    );
  });
  if (project.review_by === "photo") return photos(archive);
  const zooms = {
    minZoom: header.minZoom,
    maxZoom: header.maxZoom + CLOSER_ZOOMS,
  };
  const viewOf = (feature: Feature) => {
    const tile = byTile && mapTile(feature);
    if (tile) return tileView(tile);
    const bounds = boundsOf(feature);
    const around = (corner: L.LatLng) =>
      corner.toBounds(project.margin_meters * 2);
    const view = around(bounds.getSouthWest()).extend(
      around(bounds.getNorthEast()),
    );
    return {
      center: bounds.getCenter(),
      fit: (map: L.Map): View => ({
        center: bounds.getCenter(),
        // The margin box fills the frame unless that would cut the feature.
        zoom: Math.min(
          Math.ceil(map.getBoundsZoom(view, true) - 0.005),
          map.getBoundsZoom(bounds.pad(0.02)),
        ),
      }),
    };
  };
  const tileAt = (point: L.Point, z: number): MapTile => {
    const { x, y } = point.divideBy(256).floor();
    return { z, x, y };
  };
  const tilesOf = (map: L.Map, { center, zoom }: View, whole?: boolean) => {
    const z = Math.min(Math.round(zoom), header.maxZoom);
    const middle = map.project(center, z);
    if (!whole) return [tileAt(middle, z)];
    // A view that ends on a tile's edge does not show the next tile.
    const half = map
      .getSize()
      .multiplyBy(map.getZoomScale(z, zoom) / 2)
      .subtract([1, 1]);
    const from = tileAt(middle.subtract(half), z);
    const to = tileAt(middle.add(half), z);
    const tiles: MapTile[] = [];
    for (let x = from.x; x <= to.x; x++)
      for (let y = from.y; y <= to.y; y++) tiles.push({ z, x, y });
    return tiles;
  };
  let shown: L.Map | undefined;
  return {
    options: { ...zooms, zoomSnap: 0 },
    tall: !byTile,
    classes: classesOf(project),
    async load(tile, whole) {
      if (saved) return "saved";
      const { center, fit } = viewOf(project.features.features[tile.index]);
      let needed = [
        tileAt(
          L.CRS.EPSG3857.latLngToPoint(center, header.maxZoom),
          header.maxZoom,
        ),
      ];
      if (shown) {
        // The limit that the item on screen sets does not count for this one.
        const { minZoom } = shown.options;
        shown.options.minZoom = zooms.minZoom;
        needed = tilesOf(shown, fit(shown), whole);
        shown.options.minZoom = minZoom;
      }
      try {
        await Promise.all(needed.map(({ z, x, y }) => archive.getZxy(z, x, y)));
        return "saved";
      } catch (error) {
        if (!unreachable(error)) throw error;
        return "offline";
      }
    },
    async read(tile) {
      const feature = project.features.features[tile.index];
      const column = project.model_areas;
      const boxes = column && feature.properties?.[column];
      return {
        features: feature.geometry ? [feature] : [],
        marks: boxes ? (JSON.parse(boxes) as Geometry) : undefined,
        place(map) {
          if (!shown)
            leafletRasterLayer(archive, {
              minZoom: header.minZoom,
              maxNativeZoom: header.maxZoom,
            }).addTo(map);
          shown = map;
          return viewOf(feature).fit(map);
        },
      };
    },
  };
}

async function readEveryone(
  project: LocalProject,
): Promise<SharedCopy & { failure?: ReadFailure }> {
  const saved = async () => (await getShared(project.id)) ?? { answers: [] };
  try {
    const found = await readShared(
      project,
      AbortSignal.timeout(READ_TIMEOUT_MS),
    );
    if (typeof found !== "object")
      return { ...(await saved()), failure: found };
    const copy = { ...(await saved()), answers: found.answers };
    await keepShared(project.id, copy);
    return copy;
  } catch (error) {
    if (!unreachable(error)) throw error;
    return saved();
  }
}

const asLocal = (id: string, shared: SharedAnswer[]) =>
  shared
    .filter(({ project }) => project === id)
    .map(({ feature, answer, reasons }) => ({
      index: feature,
      answer,
      reasons,
    }));

function markDone(
  bits: Uint8Array,
  project: LocalProject,
  shared: SharedAnswer[],
): void {
  for (const { tileId } of givenAnswers(project, asLocal(project.id, shared)))
    bits[tileId >> 3] |= 1 << (tileId & 7);
}

function source(project: LocalProject): Source {
  const { id, title, question, instructions, answers = YES_NO, key } = project;
  const bits = new Uint8Array(Math.ceil(project.features.features.length / 8));
  const slug = localSlug(id);
  const column = project.model_answer;
  const creditOf = (index: number) =>
    String(
      project.features.features[index].properties?.credit ||
        project.credit ||
        "",
    );
  let people: number | undefined = 1;
  let failure: ReadFailure | undefined;
  const problem = async () => {
    if (failure === "damaged")
      return "The file with everyone's answers is damaged. Tell the person who sent the link.";
    return refuses(failure) || (await getShared(id))?.refused === key
      ? "This link can't save answers. Tell the person who sent it."
      : undefined;
  };
  return {
    id,
    href: `#/local/${id}`,
    icon: icons.category,
    title,
    question,
    answers,
    reasons: project.reasons,
    multipleReasons: project.multiple_reasons,
    suggestion: column
      ? ({ index }) =>
          suggestions(project.features.features[index].properties?.[column])
      : undefined,
    credit: project.features.features.some((_, index) => creditOf(index))
      ? ({ index }) => creditOf(index)
      : undefined,
    description: instructions,
    noun: project.review_by,
    finished: false,
    get contributors() {
      return people;
    },
    shared: !!key,
    link: project.imageryUrl
      ? {
          href: linkTo(project.source, key),
          warning:
            key &&
            "Anyone with this link can change or delete the answers. Share it only with people you trust.",
        }
      : undefined,
    swipe: project.allow_swipe,
    zoom: project.allow_zoom,
    prefetch: ITEMS_AHEAD,
    note: key
      ? "Your answers go into this project's shared answers file. Anyone with access to it can read them."
      : "Answers are saved only in this browser. Download the results to keep a copy.",
    offline: project.imageryUrl ? offline(project) : undefined,
    async progress() {
      const saved = await localAnswers(id);
      if (key) {
        const shared = await readEveryone(project);
        failure = shared.failure;
        const given = shared.answers.filter((row) => row.project === id);
        const persons = new Set(given.map(({ person }) => person));
        if (saved.length) persons.add(guestId());
        people = persons.size || undefined;
        markDone(bits, project, shared.answers);
      }
      const list = places(project);
      const mine = givenAnswers(project, saved);
      const done = countProgress(
        bits,
        list,
        mine.map(({ tileId }) => tileId),
      );
      return { list, bits, mine, done };
    },
    order: (list) => (key ? tileOrder(list, seedFor(id)) : list),
    savedOffline: async () => !!project.imagery,
    answer: async (tile, choice, reasons) => {
      const at = Date.now();
      await putLocalAnswer(
        id,
        { index: tile.index, answer: answers[choice], at, reasons },
        key
          ? {
              projectSlug: slug,
              tileId: tile.id,
              valid: choice === 0,
              at,
              guest: guestId(),
            }
          : undefined,
      );
      if (!key) return;
      void answered(slug, SHARE_AFTER_ANSWERS, SHARE_AFTER_MS);
      markDone(bits, project, (await getShared(id))?.answers ?? []);
    },
    imagery: () => imagery(project),
    async results() {
      const mine = await localAnswers(id);
      const all = key
        ? asLocal(
            id,
            combine((await readEveryone(project)).answers, id, guestId(), mine),
          )
        : mine;
      return {
        url: URL.createObjectURL(
          new Blob([JSON.stringify(results(project, all))], {
            type: "application/geo+json",
          }),
        ),
        name: `${title.replace(/[^\p{L}\p{N}]+/gu, "-")}-results.geojson`,
      };
    },
    onPending: key
      ? (listener) =>
          onSync(slug, async (pending) => listener(pending, await problem()))
      : undefined,
    remove: () => deleteLocalProject(id),
  };
}

export const local: Mode = {
  name: "local",
  about:
    "Check your own map data or photos. Your answers stay on this device, unless the project collects them.",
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
