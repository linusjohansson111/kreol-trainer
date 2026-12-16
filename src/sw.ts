/// <reference lib="webworker" />
// The service worker: the app shell, data and every card clip come from the precache, so the
// app works offline. Only same-origin requests are handled: gist sync and the Library
// (api.github.com, gist.githubusercontent.com) go straight to the network, and IndexedDB
// (recordings and Library downloads) is never touched.
import { clientsClaim } from "workbox-core";
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  matchPrecache,
  type PrecacheEntry,
  precacheAndRoute,
} from "workbox-precaching";
import { createPartialResponse } from "workbox-range-requests";
import { NavigationRoute, registerRoute } from "workbox-routing";

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: (PrecacheEntry | string)[];
};

// A new version takes over once it has installed in the background (the browser checks on
// launch, index.html also on resume). Open pages keep the code they loaded, so the user
// sees it on the launch after that, without a prompt or a reload.
self.skipWaiting();
clientsClaim();

// iOS fetches audio with range requests and won't play a plain 200, so clips are answered
// with partial responses from the precache. Registered before the precache route to win.
registerRoute(
  ({ url, sameOrigin }) =>
    sameOrigin && /\/audio\/[^/]+\.m4a$/.test(url.pathname),
  async ({ request }) => {
    const clip = await matchPrecache(request.url);
    if (!clip) return fetch(request);
    return request.headers.has("range")
      ? createPartialResponse(request, clip)
      : clip;
  },
);

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
registerRoute(new NavigationRoute(createHandlerBoundToURL("index.html")));
