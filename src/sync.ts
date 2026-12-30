import { backoff, sendPending } from "./outbox";
import { pendingAnswers, type Answer } from "./store";

const SEND_AFTER_ANSWERS = 10;
const SEND_AFTER_MS = 5_000;

type Listener = (pending: Answer[]) => void;

const countOf = (pending: Answer[], projectSlug: string) =>
  pending.filter((answer) => answer.projectSlug === projectSlug).length;

const listeners = new Set<Listener>();
let timer: ReturnType<typeof setTimeout> | undefined;
let failures = 0;
let running: Promise<void> | undefined;

async function notify(): Promise<void> {
  const pending = await pendingAnswers();
  listeners.forEach((listener) => listener(pending));
}

export function onSync(
  projectSlug: string,
  tell: (pending: number) => void,
): () => void {
  const listener: Listener = (pending) => tell(countOf(pending, projectSlug));
  listeners.add(listener);
  void notify();
  void syncNow();
  return () => listeners.delete(listener);
}

function schedule(delay: number): void {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), delay);
}

function syncNow(keepalive = false): Promise<void> {
  running ??= (async () => {
    try {
      const retry = await sendPending(keepalive);
      failures = retry ? failures + 1 : 0;
      if (retry) schedule(backoff(failures));
      await notify();
    } finally {
      running = undefined;
    }
  })();
  return running;
}

type SyncCapableRegistration = ServiceWorkerRegistration & {
  sync?: { register: (tag: string) => Promise<void> };
};

async function registerBackgroundSync(): Promise<void> {
  if (!("serviceWorker" in navigator && navigator.serviceWorker.controller))
    return;
  const registration = (await navigator.serviceWorker
    .ready) as SyncCapableRegistration;
  try {
    await registration.sync?.register("answers");
  } catch (error) {
    // NotAllowedError when sync is disabled (wicg.github.io/background-sync/spec); headless Chromium was seen to throw UnknownError.
    if (
      !(error instanceof DOMException) ||
      !["UnknownError", "NotAllowedError"].includes(error.name)
    )
      throw error;
  }
}

export async function answered(
  projectSlug: string,
  atAnswers = SEND_AFTER_ANSWERS,
  afterMs = SEND_AFTER_MS,
): Promise<void> {
  const pending = countOf(await pendingAnswers(), projectSlug);
  if (pending >= atAnswers) void syncNow();
  else schedule(afterMs);
  await notify();
  await registerBackgroundSync();
}

export function startSync(): void {
  window.addEventListener("online", () => void syncNow());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void syncNow(true);
  });
  window.addEventListener("pagehide", () => void syncNow(true));
  void syncNow();
}
