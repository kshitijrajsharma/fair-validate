import {
  doneBits,
  fileUrl,
  getProject,
  guestId,
  listProjects,
  tileList,
  type Project,
} from "./api";
import { icons } from "./icons";
import { labelFeatures } from "./render";
import {
  YES_NO,
  type Imagery,
  type Mode,
  type Offline,
  type Progress,
  type Source,
} from "./source";
import { projectAnswers, saveAnswer, tileKeys } from "./store";
import { answered, onSync } from "./sync";
import {
  countProgress,
  ProjectTiles,
  storageFull,
  tileOrder,
  unreachable,
  type Tile,
} from "./tiles";
import { count, question, remember } from "./ui";

const CLOSER_ZOOMS = 3;

function seedFor(slug: string): number {
  let hash = 0;
  for (const char of slug + guestId())
    hash = (Math.imul(hash, 31) + char.charCodeAt(0)) | 0;
  return hash;
}

async function progress(project: Project): Promise<Progress> {
  const [list, bits, mine] = await Promise.all([
    tileList(project),
    doneBits(project.slug),
    projectAnswers(project.slug),
  ]);
  const done = countProgress(
    bits,
    list,
    mine.map((answer) => answer.tileId),
  );
  return {
    list,
    bits,
    mine: mine.map(({ tileId, valid, at }) => ({
      tileId,
      choice: valid ? 0 : 1,
      at,
    })),
    done,
  };
}

function offline(slug: string, tiles: ProjectTiles): Offline {
  const key = `offline-${slug}`;
  const isOn = () => remember(key) === "on";
  return {
    isOn,
    async label() {
      const saved = (await tileKeys(`${slug}/imagery/`)).length;
      return saved ? `${count(saved, "tile")} saved` : "Save for offline";
    },
    async keep(open, onStep, signal) {
      remember(key, "on");
      let saved = 0;
      for (const tile of open) {
        if (signal.aborted) break;
        try {
          await tiles.save(tile);
          onStep(
            `Saving ${(++saved).toLocaleString()} of ${count(open.length, "tile")}`,
            saved / open.length,
          );
        } catch (error) {
          if (unreachable(error))
            return `Saved ${count(saved, "tile")} more. Saving goes on when you are back online.`;
          if (!storageFull(error)) throw error;
          return `Storage is full after ${count(saved, "tile")} more. Free some space to save the rest.`;
        }
      }
      return undefined;
    },
    async drop() {
      remember(key, "off");
    },
  };
}

async function imagery(
  project: Project,
  tiles: ProjectTiles,
): Promise<Imagery> {
  const [{ default: L }, classes] = await Promise.all([
    import("leaflet"),
    project.type === "training"
      ? tiles.classes().catch((error: unknown) => {
          // Offline before the classes were ever fetched, outlines stay red.
          if (!unreachable(error)) throw error;
          return undefined;
        })
      : undefined,
  ]);
  let overlay: L.ImageOverlay | undefined;
  return {
    options: { zoomSnap: 0 },
    tall: false,
    classes,
    async load(tile) {
      try {
        return (await tiles.save(tile)) ? "saved" : "absent";
      } catch (error) {
        if (!unreachable(error)) throw error;
        return "offline";
      }
    },
    async read(tile) {
      const [picture, labels] = await Promise.all([
        tiles.get("imagery", tile),
        tiles.get("labels", tile),
      ]);
      if (!picture) throw new Error("This tile has no imagery");
      const corner = (x: number, y: number) =>
        L.CRS.EPSG3857.pointToLatLng(L.point(x * 256, y * 256), tile.z);
      const limit = L.latLngBounds(
        corner(tile.x, tile.y + 1),
        corner(tile.x + 1, tile.y),
      );
      return {
        features: labels ? labelFeatures(labels, tile) : [],
        place(map) {
          const url = URL.createObjectURL(
            new Blob([picture], { type: "image/webp" }),
          );
          overlay?.remove();
          overlay = L.imageOverlay(url, limit)
            .on("remove", () => URL.revokeObjectURL(url))
            .addTo(map);
          const zoom = tile.z + Math.log2(map.getSize().x / 256);
          map.options.maxZoom = zoom + CLOSER_ZOOMS;
          return { center: corner(tile.x + 0.5, tile.y + 0.5), zoom, limit };
        },
      };
    },
  };
}

function source(project: Project): Source {
  const { slug } = project;
  const url = fileUrl(slug);
  const tiles = new ProjectTiles(slug, url);
  const saved = offline(slug, tiles);
  const finished = project.status === "finished";
  return {
    id: slug,
    href: `#/p/${slug}`,
    icon: project.type === "prediction" ? icons.category : icons.building,
    title: project.title,
    question: question(project.description),
    answers: YES_NO,
    description: project.description,
    noun: "tile",
    finished,
    contributors: project.respondent_count,
    shared: true,
    swipe: true,
    zoom: true,
    prefetch: 100,
    offline: saved,
    progress: () => progress(project),
    order: (list) => tileOrder(list, seedFor(slug)),
    savedOffline: async () =>
      saved.isOn() && (await tileKeys(`${slug}/imagery/`)).length > 0,
    async answer(tile: Tile, choice: number) {
      await saveAnswer({
        projectSlug: slug,
        tileId: tile.id,
        valid: choice === 0,
        at: Date.now(),
        guest: guestId(),
      });
      void answered();
    },
    imagery: () => imagery(project, tiles),
    results: finished ? url("results.parquet") : undefined,
    onPending: finished ? undefined : onSync,
  };
}

export const fair: Mode = {
  name: "fair",
  about:
    "Check the training data and predictions of fAIr, an AI mapping tool. You don't need an account.",
  empty: `<p class="empty">Nothing to check right now. Come back later.</p>`,
  list: async () => (await listProjects()).map(source),
  open: async (slug) => source(await getProject(slug)),
};
