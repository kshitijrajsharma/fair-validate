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
  suggestion_column?: string;
  suggestion_boxes?: string;
  /** Absent in projects saved before tile projects existed. */
  review_by?: "feature" | "tile";
  answers?: string[];
  reasons?: string[];
  multiple_reasons?: boolean;
  answers_dataset?: string;
  key?: string;
  source: string;
  imageryUrl?: string;
  imageryVersion?: string;
  imagerySize?: number;
  openedAt: number;
  features: FeatureCollection;
  imagery?: Blob;
};
export type LocalAnswer = {
  index: number;
  answer?: string;
  /** Older saved answers have this and no `answer`. */
  valid?: boolean;
  at?: number;
  reasons?: string[];
};

export type SharedAnswer = {
  project: string;
  feature: number;
  person: string;
  answer: string;
  at: string;
  reasons?: string[];
};
export type SharedCopy = {
  answers: SharedAnswer[];
  /** The key that the dataset last refused. */
  refused?: string;
};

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

async function transact<T>(
  names: StoreName[],
  mode: IDBTransactionMode,
  act: (transaction: IDBTransaction) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(names, mode);
    const request = act(transaction);
    // A write is only stored once its transaction commits; QuotaExceededError arrives as an abort.
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error ?? request.error);
  });
}

const run = <T>(
  name: StoreName,
  mode: IDBTransactionMode,
  act: (store: IDBObjectStore) => IDBRequest<T>,
) =>
  transact([name], mode, (transaction) => act(transaction.objectStore(name)));

const answerKey = ({ projectSlug, tileId }: Answer) =>
  `${projectSlug}:${tileId}`;

const tileRange = (prefix: string) => IDBKeyRange.bound(prefix, `${prefix}￿`);
export const getTile = (key: string) =>
  run<ArrayBuffer | undefined>("tiles", "readonly", (s) => s.get(key));
export const putTile = (key: string, data: ArrayBuffer) =>
  run("tiles", "readwrite", (s) => s.put(data, key));
export const tileKeys = (prefix: string) =>
  run<IDBValidKey[]>("tiles", "readonly", (s) =>
    s.getAllKeys(tileRange(prefix)),
  );
export const deleteTiles = (prefix: string) =>
  run("tiles", "readwrite", (s) => s.delete(tileRange(prefix)));
export const getFile = (url: string) =>
  run<ArrayBuffer | undefined>("files", "readonly", (s) => s.get(url));
export const putFile = (url: string, data: ArrayBuffer) =>
  run("files", "readwrite", (s) => s.put(data, url));

export const getShared = (id: string) =>
  run<SharedCopy | undefined>("files", "readonly", (s) =>
    s.get(`shared/${id}`),
  );
export const putShared = (id: string, copy: SharedCopy) =>
  run("files", "readwrite", (s) => s.put(copy, `shared/${id}`));

export function saveAnswer(answer: Answer) {
  const key = answerKey(answer);
  return transact(["answers", "outbox"], "readwrite", (transaction) => {
    transaction.objectStore("answers").put(answer, key);
    return transaction.objectStore("outbox").put(answer, key);
  });
}

export const projectAnswers = (projectSlug: string) =>
  run<Answer[]>("answers", "readonly", (s) =>
    s.getAll(IDBKeyRange.bound(`${projectSlug}:`, `${projectSlug}:￿`)),
  );
export const pendingAnswers = () =>
  run<Answer[]>("outbox", "readonly", (s) => s.getAll());
export function removeSent(answer: Answer) {
  const key = answerKey(answer);
  return run<Answer | undefined>("outbox", "readwrite", (store) => {
    const current = store.get(key);
    current.onsuccess = () => {
      if (current.result?.at === answer.at) store.delete(key);
    };
    return current;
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
export const putLocalAnswer = (
  id: string,
  answer: LocalAnswer,
  outgoing?: Answer,
) =>
  transact(["localAnswers", "outbox"], "readwrite", (transaction) => {
    if (outgoing)
      transaction.objectStore("outbox").put(outgoing, answerKey(outgoing));
    return transaction
      .objectStore("localAnswers")
      .put(answer, [id, answer.index]);
  });
export async function deleteLocalProject(id: string): Promise<void> {
  await deleteTiles(`${id}/`);
  await run("files", "readwrite", (s) => s.delete(`shared/${id}`));
  await run("localAnswers", "readwrite", (s) => s.delete(localAnswerRange(id)));
  await run("localProjects", "readwrite", (s) => s.delete(id));
}
