import { readFile } from "node:fs/promises";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  keepOffline,
  keepOnline,
  linkIn,
  linkTo,
  openFiles,
  openLink,
} from "./local-open";
import type { LocalProject } from "./store";

const saved = new Map<string, LocalProject>();
const deleteTiles = vi.hoisted(() => vi.fn());

vi.mock("./store", () => ({
  deleteTiles,
  getLocalProject: async (id: string) => saved.get(id),
  localProjects: async () => [...saved.values()],
  putLocalProject: async (project: LocalProject) => {
    saved.set(project.id, project);
  },
}));

const YAML = `title: Potholes
question: Is this a pothole?
features: potholes.geojson
imagery: orthophoto.tif
`;
const LINK = "https://bucket.example/road/project.yaml";
let three: BodyInit;
let two: BodyInit;

function serve({
  yaml = YAML,
  features = three,
  imagery = "imagery",
  version = "Last-Modified",
} = {}) {
  const files: Record<string, BodyInit> = {
    [LINK]: yaml,
    "https://bucket.example/road/project.parquet": features,
    "https://bucket.example/road/project.pmtiles": imagery,
  };
  vi.stubGlobal("fetch", async (url: string) =>
    url in files
      ? new Response(files[url], {
          headers: { [version]: imagery, "Content-Length": "7" },
        })
      : new Response(null, { status: 404 }),
  );
}

function disconnect(onLine: boolean) {
  vi.stubGlobal("navigator", { onLine });
  vi.stubGlobal("location", { origin: "https://app.example" });
  vi.stubGlobal("fetch", () =>
    Promise.reject(new TypeError("Failed to fetch")),
  );
}

const open = () => openLink(LINK, () => {});

beforeAll(async () => {
  three = await readFile("src/fixtures/points.parquet");
  two = await readFile("src/fixtures/two-points.parquet");
});

afterEach(() => {
  saved.clear();
  deleteTiles.mockClear();
  vi.unstubAllGlobals();
});

describe("openLink", () => {
  it("does not wait for the browser's storage permission", async () => {
    serve();
    vi.stubGlobal("navigator", {
      storage: { persist: () => new Promise(() => {}) },
    });

    expect(saved.has(await open())).toBe(true);
  });

  it("finds both files next to the YAML file and leaves the imagery online", async () => {
    serve();
    const project = saved.get(await open());

    expect(project?.features.features).toHaveLength(3);
    expect(project?.imageryUrl).toBe(
      "https://bucket.example/road/project.pmtiles",
    );
    expect(project?.imagery).toBeUndefined();
    expect(project?.imagerySize).toBe(7);
  });

  it("takes a changed question and keeps the offline imagery", async () => {
    serve();
    const id = await open();
    await keepOffline(saved.get(id)!, () => {});
    const imagery = saved.get(id)?.imagery;
    serve({ yaml: YAML.replace("Is this a pothole?", "Deep pothole?") });

    expect(await open()).toBe(id);
    expect(saved.get(id)?.question).toBe("Deep pothole?");
    expect(await imagery?.text()).toBe("imagery");
    expect(saved.get(id)?.imagery).toBe(imagery);
  });

  it("updates offline imagery rebuilt under the same name", async () => {
    serve();
    const id = await open();
    await keepOffline(saved.get(id)!, () => {});
    serve({ imagery: "sharper imagery" });

    expect(await open()).toBe(id);
    expect(await saved.get(id)?.imagery?.text()).toBe("sharper imagery");
  });

  it("keeps offline imagery that a server without dates has not changed", async () => {
    serve({ version: "ETag" });
    const id = await open();
    await keepOffline(saved.get(id)!, () => {});
    const { imagery } = saved.get(id)!;

    await open();
    expect(saved.get(id)?.imagery).toBe(imagery);
  });

  it("deletes the kept tiles when the imagery is saved whole or has changed", async () => {
    serve();
    const id = await open();
    deleteTiles.mockClear();

    await open();
    expect(deleteTiles).not.toHaveBeenCalled();
    await keepOffline(saved.get(id)!, () => {});
    expect(deleteTiles).toHaveBeenCalledWith(`${id}/`);
    deleteTiles.mockClear();
    serve({ imagery: "sharper imagery" });
    await open();
    expect(deleteTiles).toHaveBeenCalledWith(`${id}/`);
  });

  it("goes back to online imagery and keeps the link", async () => {
    serve();
    const id = await open();
    await keepOffline(saved.get(id)!, () => {});
    await keepOnline(id);

    expect(saved.get(id)?.imagery).toBeUndefined();
    expect(saved.get(id)?.imageryUrl).toContain("project.pmtiles");
  });

  it("saves nothing when the download is cancelled", async () => {
    serve();
    const id = await open();
    const answer = fetch;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      init.signal?.throwIfAborted();
      return answer(url);
    });
    const cancelled = AbortSignal.abort();

    await expect(
      keepOffline(saved.get(id)!, () => {}, cancelled),
    ).rejects.toThrow("aborted");
    expect(saved.get(id)?.imagery).toBeUndefined();
  });

  it("explains a download that stops halfway", async () => {
    serve();
    const id = await open();
    const body = new ReadableStream({
      pull: (stream) => stream.error(new TypeError("network error")),
    });
    vi.stubGlobal("fetch", async () => new Response(body));

    await expect(keepOffline(saved.get(id)!, () => {})).rejects.toThrow(
      "Saving stopped",
    );
    expect(saved.get(id)?.imagery).toBeUndefined();
  });

  it("does not bring back a project removed during the download", async () => {
    serve();
    const id = await open();
    await keepOffline(saved.get(id)!, () => saved.delete(id));

    expect(saved.size).toBe(0);
  });

  it("explains a link that does not name a YAML file", async () => {
    vi.stubGlobal("fetch", async () => new Response(YAML));

    for (const link of ["https://bucket.example/road", "road/project.yaml"])
      await expect(openLink(link, () => {})).rejects.toThrow("ends in .yaml");
  });

  it("makes another project when the features change", async () => {
    serve();
    const id = await open();
    serve({ features: two });

    expect(await open()).not.toBe(id);
  });

  it("opens the most recently opened copy offline", async () => {
    vi.spyOn(Date, "now").mockReturnValueOnce(1).mockReturnValueOnce(2);
    serve();
    await open();
    serve({ features: two });
    const latest = await open();
    disconnect(false);

    expect(await open()).toBe(latest);
  });

  it("reports an unreadable link while online, even with a saved copy", async () => {
    serve();
    await open();
    disconnect(true);

    await expect(open()).rejects.toThrow("CORS");
  });
});

describe("openLink with a key", () => {
  const openShared = (key?: string) => openLink(LINK, () => {}, key);

  it("keeps the key when the link is opened again without one", async () => {
    serve({ yaml: `${YAML}save_answers_to: me/answers\n` });

    const id = await openShared("hf_abc");
    await openShared();

    expect(saved.get(id)?.key).toBe("hf_abc");
  });

  it("explains a project file that names no dataset", async () => {
    serve();

    await expect(openShared("hf_abc")).rejects.toThrow("save_answers_to");
  });
});

describe("openFiles", () => {
  it("opens a project from its three files", async () => {
    const id = await openFiles([
      new File([YAML], "project.yaml"),
      new File([three as BlobPart], "potholes.parquet"),
      new File(["imagery"], "potholes.pmtiles"),
    ]);

    expect(saved.get(id)?.features.features).toHaveLength(3);
    expect(await saved.get(id)?.imagery?.text()).toBe("imagery");
  });

  it("asks for all three files", async () => {
    const files = [
      new File([YAML], "project.yaml"),
      new File([three as BlobPart], "potholes.parquet"),
    ];
    await expect(openFiles(files)).rejects.toThrow("PMTiles files together");
  });
});

describe("linkIn", () => {
  it("reads a link typed as is and one made by the app", () => {
    const signed = `${LINK}?a=1&b=2`;

    expect(linkIn(`#/local?project=${signed}`)).toEqual({ url: signed });
    expect(linkIn(linkTo(signed))).toEqual({ url: signed });
    expect(linkIn(`${linkTo(signed)}&key=hf_abc`)).toEqual({
      url: signed,
      key: "hf_abc",
    });
    expect(linkIn(`#/local?project=${LINK}&key=hf_abc.`)).toEqual({
      url: LINK,
      key: "hf_abc",
    });
    expect(linkIn(`#/local?project=${LINK}?alt=media&key=other`)).toEqual({
      url: `${LINK}?alt=media&key=other`,
    });
    expect(linkIn("#/local/c8e201b8")).toBeUndefined();
  });
});

describe("linkTo", () => {
  it("puts the key after the encoded project link", () => {
    expect(linkTo("https://a.example/b.yaml?c=1&d=2", "hf_abc")).toBe(
      "#/local?project=https%3A%2F%2Fa.example%2Fb.yaml%3Fc%3D1%26d%3D2&key=hf_abc",
    );
  });
});
