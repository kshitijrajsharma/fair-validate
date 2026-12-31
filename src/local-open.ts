import type { FeatureCollection } from "geojson";

import { readConfig, readFeatures } from "./local-format";
import {
  deleteTiles,
  getLocalProject,
  localProjects,
  putLocalProject,
  type LocalProject,
} from "./store";
import { storageFull } from "./tiles";

// Answers are keyed by feature position, so changed features must become another project.
async function projectId(
  source: string,
  features: FeatureCollection,
): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${source}\n${JSON.stringify(features)}`),
  );
  return [...new Uint8Array(digest).slice(0, 8)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function save(project: LocalProject): Promise<string> {
  try {
    await putLocalProject(project);
  } catch (error) {
    if (!storageFull(error)) throw error;
    throw new Error(
      "This device's storage is full. Free some space, then try again.",
    );
  }
  // Firefox asks the user, so the project opens without waiting for the answer.
  void navigator.storage?.persist();
  return project.id;
}

export async function openFiles(files: File[]): Promise<string> {
  const yaml = files.filter((file) => /\.ya?ml$/i.test(file.name));
  if (yaml.length !== 1)
    throw new Error(
      "Choose one project's YAML, Parquet and PMTiles files together.",
    );
  const config = readConfig(await yaml[0].text());
  const named = (path: string): File => {
    const name = path.split("/").pop();
    const file = files.find((candidate) => candidate.name === name);
    if (!file) throw new Error(`Choose ${name} together with the YAML file.`);
    return file;
  };
  const imagery = named(config.imagery);
  const features = await readFeatures(
    await named(config.features).arrayBuffer(),
    config.review_by === "tile",
    config.suggestion_boxes,
  );
  const source = yaml[0].name;
  const id = await projectId(source, features);
  return save({
    ...config,
    id,
    source,
    features,
    imagery,
    openedAt: Date.now(),
  });
}

class UnreachableError extends Error {}

async function read(url: string, signal?: AbortSignal): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-cache", signal });
  } catch (error) {
    // fetch rejects with TypeError without a network and when CORS blocks the read.
    if (!(error instanceof TypeError)) throw error;
    throw new UnreachableError(
      `${url} could not be read. Check the link and your connection, and that its server allows reads from ${location.origin} (CORS).`,
    );
  }
  if (!response.ok)
    throw new Error(`${url} could not be read (error ${response.status}).`);
  return response;
}

type OnProgress = (loaded: number) => void;

async function download(
  response: Response,
  onProgress: OnProgress,
): Promise<Blob> {
  if (!response.body) throw new Error("The imagery file is empty.");
  const reader = response.body.getReader();
  const parts: Blob[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read().catch((error: unknown) => {
      // The stream rejects with TypeError when the connection drops.
      if (!(error instanceof TypeError)) throw error;
      throw new Error("Saving stopped. Check your connection, then try again.");
    });
    if (done) return new Blob(parts);
    parts.push(new Blob([value]));
    loaded += value.length;
    onProgress(loaded);
  }
}

const fileUrl = (path: string, source: string): string => {
  if (!URL.canParse(path, source))
    throw new Error(`"${path}" in the project file is not a valid link.`);
  return new URL(path, source).href;
};

const describe = ({ headers }: Response, url: string) => {
  // Hugging Face sends an ETag and no Last-Modified.
  const version = headers.get("Last-Modified") ?? headers.get("ETag");
  return {
    imageryVersion: version ? `${url} ${version}` : undefined,
    imagerySize: Number(headers.get("Content-Length")) || undefined,
  };
};

async function fetchProject(
  source: string,
  onProgress: OnProgress,
  key?: string,
): Promise<string> {
  const config = readConfig(await (await read(source)).text());
  if (key && !config.answers_dataset)
    throw new Error(
      "This link has a key, but the project file has no answers_dataset. Ask the person who sent the link to add it.",
    );
  const features = await readFeatures(
    await (await read(fileUrl(config.features, source))).arrayBuffer(),
    config.review_by === "tile",
    config.suggestion_boxes,
  );
  const id = await projectId(source, features);
  const imageryUrl = fileUrl(config.imagery, source);
  const response = await read(imageryUrl);
  const about = describe(response, imageryUrl);
  const saved = await getLocalProject(id);
  let imagery = saved?.imagery;
  const current =
    about.imageryVersion && about.imageryVersion === saved?.imageryVersion;
  if (imagery && !current) imagery = await download(response, onProgress);
  else await response.body?.cancel();
  if (!current) await deleteTiles(`${id}/`);
  return save({
    ...config,
    ...about,
    key: config.answers_dataset && (key ?? saved?.key),
    id,
    source,
    features,
    imagery,
    imageryUrl,
    openedAt: Date.now(),
  });
}

export async function keepOffline(
  { id, imageryUrl }: LocalProject,
  onProgress: OnProgress,
  signal?: AbortSignal,
): Promise<void> {
  if (!imageryUrl) throw new Error("This project has no imagery link.");
  const response = await read(imageryUrl, signal);
  const imagery = await download(response, onProgress);
  const project = await getLocalProject(id);
  if (project)
    await save({ ...project, ...describe(response, imageryUrl), imagery });
  await deleteTiles(`${id}/`);
}

export async function keepOnline(id: string): Promise<void> {
  const project = await getLocalProject(id);
  if (project) await save({ ...project, imagery: undefined });
}

export async function openLink(
  source: string,
  onProgress: OnProgress,
  key?: string,
): Promise<string> {
  try {
    return await fetchProject(source, onProgress, key);
  } catch (error) {
    if (!(error instanceof UnreachableError) || navigator.onLine) throw error;
    const [saved] = (await localProjects())
      .filter((project) => project.source === source)
      .sort((a, b) => b.openedAt - a.openedAt);
    if (!saved) throw error;
    return saved.id;
  }
}

const LINK = "#/local?project=";

export const linkTo = (url: string, key?: string) =>
  `${LINK}${encodeURIComponent(url)}${key ? `&key=${key}` : ""}`;

export type Link = { url: string; key?: string };

export function linkIn(hash: string): Link | undefined {
  if (!hash.startsWith(LINK)) return undefined;
  const [, link, key] = hash
    .slice(LINK.length)
    .match(/^(.*?)(?:&key=(hf_\w+).*)?$/) as RegExpMatchArray;
  return {
    url: /^https?%3A/i.test(link) ? decodeURIComponent(link) : link,
    key,
  };
}
