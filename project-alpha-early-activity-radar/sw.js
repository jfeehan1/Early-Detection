const CACHE = "alpha-radar-v3";
const ASSETS = ["./", "./index.html", "./styles.css", "./app.js", "./manifest.webmanifest"];
self.addEventListener("install", event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS))));
self.addEventListener("fetch", event => { if (event.request.url.includes("api.dexscreener.com")) return; event.respondWith(caches.match(event.request).then(hit => hit || fetch(event.request))); });
