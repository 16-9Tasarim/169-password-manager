// v1.2.27: bumped so the fixed worker replaces the old one right away (skipWaiting + clients.claim).
const CACHE = "pm169-v3";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(["/manifest.json", "/icons/icon.svg"])));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // v1.2.27: never touch other sites' requests (Google sign-in, Firebase, site icons…) or anything but GET.
  // A fetch() made inside the worker obeys the worker's own CSP, which does not list apis.google.com: proxying it
  // broke Google sign-in («auth/internal-error») on every repeat visit. The browser now loads those directly.
  if (url.origin !== self.location.origin || event.request.method !== "GET") return;
  if (url.pathname.startsWith("/api/")) return;
  if (event.request.mode === "navigate" || url.pathname === "/" || url.pathname.endsWith(".html")) {
    event.respondWith(fetch(event.request));
    return;
  }
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request).then((hit) => hit || Response.error())));
});
