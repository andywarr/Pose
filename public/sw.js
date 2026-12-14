const CACHE_NAME = "snowboard-pose-v11";
const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          PRECACHE_URLS.map((url) =>
            fetch(new Request(url, { cache: "reload" })).then((response) => {
              if (!response.ok) {
                throw new Error(`Failed to precache ${url}: ${response.status}`);
              }
              return cache.put(url, response);
            })
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => {
        const staleKeys = keys.filter((key) => key !== CACHE_NAME);
        return Promise.all(staleKeys.map((key) => caches.delete(key))).then(
          () => staleKeys.length > 0
        );
      })
      .then((replacedOldCache) =>
        self.clients.claim().then(() => {
          if (!replacedOldCache) return;
          return self.clients.matchAll({ type: "window" }).then((clients) =>
            Promise.all(
              clients.map((client) =>
                typeof client.navigate === "function"
                  ? client.navigate(client.url).catch(() => {})
                  : Promise.resolve()
              )
            )
          );
        })
      )
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.href.startsWith(self.registration.scope)) return;

  // Network-first (revalidating HTTP cache) for HTML navigations so deploys appear immediately
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(new Request(request.url, { cache: "no-cache" }))
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copy));
          }
          return response;
        })
        .catch(() =>
          caches.match("./index.html").then((cached) => cached || caches.match("./"))
        )
    );
    return;
  }

  // Network-first for manifest so PWA metadata updates cleanly
  if (url.pathname.endsWith("/manifest.json")) {
    event.respondWith(
      fetch(new Request(request.url, { cache: "no-cache" }))
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Cache-first with runtime caching for hashed bundles and icons
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
