const CACHE = "touchgrass-v4";

const ASSETS = [
  "/",
  "/index.html",
  "/style.css",
  "/script.js",
  "/liquid-glass.css",
  "/liquid-glass.js",
  "/glass-blobs.js",
  "/glass-page.js",
  "/glass.js",
  "/lib/uwu-request-signing.js",
  "/tgs-main.png",
  "/favicon.ico",
  "/manifest.json"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  // Only handle GET requests; skip POST and other methods
  if (event.request.method !== "GET") return;

  // Skip cross-origin requests (ads, analytics, etc.)
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fetched = fetch(event.request).then((response) => {
        // Only cache valid same-origin responses
        if (response && response.status === 200 && response.type === "basic") {
          const clone = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, clone));
        }
        return response;
      }).catch(() => cached);
      return cached || fetched;
    })
  );
});
