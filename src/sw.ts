import { CacheableResponsePlugin } from "workbox-cacheable-response";
import { ExpirationPlugin } from "workbox-expiration";
import { cleanupOutdatedCaches, precacheAndRoute } from "workbox-precaching";
import { registerRoute } from "workbox-routing";
import { NetworkFirst } from "workbox-strategies";

import { sendPending } from "./outbox";

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Parameters<typeof precacheAndRoute>[0];
};

type SyncEvent = ExtendableEvent & { tag: string };

void self.skipWaiting();
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
registerRoute(
  ({ request, url }) =>
    request.destination === "image" && url.origin !== self.location.origin,
  new NetworkFirst({
    cacheName: "description-images",
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 30, purgeOnQuotaError: true }),
    ],
  }),
);

// WebKit drops the headers of a cross-origin request that the worker leaves to the browser once it is redirected (https://github.com/WebKit/WebKit/pull/86348).
registerRoute(
  ({ request, url }) =>
    url.origin !== self.location.origin &&
    (request.headers.has("Range") || request.headers.has("Authorization")),
  ({ request }) => fetch(request),
);

self.addEventListener("sync", (event) => {
  const sync = event as SyncEvent;
  if (sync.tag !== "answers") return;
  sync.waitUntil(
    sendPending().then((retry) => {
      if (retry)
        throw new Error(
          "Answers not sent yet; the browser retries the sync later.",
        );
    }),
  );
});
