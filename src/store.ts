import type { FeatureCollection } from "geojson";

export type LocalProject = {
  id: string;
  title: string;
  question: string;
  description: string;
  margin: number;
  swipe?: boolean;
  zoom?: boolean;
  class_column?: string;
  source: string;
  imageryUrl?: string;
  imageryVersion?: string;
  imagerySize?: number;
  openedAt: number;
  features: FeatureCollection;
  imagery?: Blob;
};
export type LocalAnswer = { index: number; valid: boolean; at?: number };

export type Answer = {
  projectSlug: string;
  tileId: number;
  valid: boolean;
  at: number;
  guest: string;
};

type StoreName =
  | "tiles"
  | "answers"
  | "outbox"
  | "files"
  | "localProjects"
  | "localAnswers";
const STORES: StoreName[] = [
  "tiles",
  "answers",
  "outbox",
  "files",
  "localProjects",
  "localAnswers",
];

let database: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("fair-validate", 4);
    request.onupgradeneeded = (event) => {
      // Entries before version 3 are keyed by the numeric project id, which the app no longer uses.
      for (const name of STORES)
        if (!request.result.objectStoreNames.contains(name))
          request.result.createObjectStore(name);
        else if (event.oldVersion < 3)
          request.transaction!.objectStore(name).clear();
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close();
        database = undefined;
      };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      database = undefined;
      reject(new Error("Close other fAIr Validate tabs to finish updating."));
    };
  });
  return database;
}

async function run<T>(
  name: StoreName,
  mode: IDBTransactionMode,
  act: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(name, mode);
    const request = act(transaction.objectStore(name));
    // A write is only stored once its transaction commits; QuotaExceededError arrives as an abort.
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error ?? request.error);
  });
}

export const answerKey = (projectSlug: string, tileId: number) =>
  `${projectSlug}:${tileId}`;

export const getTile = (key: string) =>
  run<ArrayBuffer | undefined>("tiles", "readonly", (s) => s.get(key));
export const putTile = (key: string, data: ArrayBuffer) =>
  run("tiles", "readwrite", (s) => s.put(data, key));
export const tileKeys = (prefix: string) =>
  run<IDBValidKey[]>("tiles", "readonly", (s) =>
    s.getAllKeys(IDBKeyRange.bound(prefix, `${prefix}￿`)),
  );
export const getFile = (url: string) =>
  run<ArrayBuffer | undefined>("files", "readonly", (s) => s.get(url));
export const putFile = (url: string, data: ArrayBuffer) =>
  run("files", "readwrite", (s) => s.put(data, url));
export const deleteTile = (key: string) =>
  run("tiles", "readwrite", (s) => s.delete(key));

export async function saveAnswer(answer: Answer): Promise<void> {
  const key = answerKey(answer.projectSlug, answer.tileId);
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(["answers", "outbox"], "readwrite");
    transaction.objectStore("answers").put(answer, key);
    transaction.objectStore("outbox").put(answer, key);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

export const projectAnswers = (projectSlug: string) =>
  run<Answer[]>("answers", "readonly", (s) =>
    s.getAll(IDBKeyRange.bound(`${projectSlug}:`, `${projectSlug}:￿`)),
  );
export const pendingAnswers = () =>
  run<Answer[]>("outbox", "readonly", (s) => s.getAll());
export async function removeSent(answer: Answer): Promise<void> {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("outbox", "readwrite");
    const store = tx.objectStore("outbox");
    const key = answerKey(answer.projectSlug, answer.tileId);
    const current = store.get(key);
    current.onsuccess = () => {
      if ((current.result as Answer | undefined)?.at === answer.at)
        store.delete(key);
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

const localAnswerRange = (id: string) =>
  IDBKeyRange.bound([id, 0], [id, Infinity]);

export const localProjects = () =>
  run<LocalProject[]>("localProjects", "readonly", (s) => s.getAll());
export const getLocalProject = (id: string) =>
  run<LocalProject | undefined>("localProjects", "readonly", (s) => s.get(id));
export const putLocalProject = (project: LocalProject) =>
  run("localProjects", "readwrite", (s) => s.put(project, project.id));
export const localAnswers = (id: string) =>
  run<LocalAnswer[]>("localAnswers", "readonly", (s) =>
    s.getAll(localAnswerRange(id)),
  );
export const putLocalAnswer = (id: string, answer: LocalAnswer) =>
  run("localAnswers", "readwrite", (s) => s.put(answer, [id, answer.index]));
export async function deleteLocalProject(id: string): Promise<void> {
  await run("localAnswers", "readwrite", (s) => s.delete(localAnswerRange(id)));
  await run("localProjects", "readwrite", (s) => s.delete(id));
}
