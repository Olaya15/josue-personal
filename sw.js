// Solo recursos públicos. No interceptar Supabase, credenciales, consultas o exportaciones.
const prefix = 'josue-system:' + self.registration.scope + ':';
const version = prefix + '0.4.1';
const paths = [
  './',
  './index.html',
  './style.css?v=30',
  './stats.css',
  './goals.css?v=40',
  './goals.js',
  './goal-ui.js',
  './horizon.svg?v=24',
  './horizon-static.svg',
  './mark.svg?v=7',
  './app.js',
  './client.js',
  './recovery.js',
  './data.js',
  './domain.js',
  './ui.js',
  './stats.js',
  './vendor/supabase.js',
  './manifest.webmanifest',
  './icons/180.png',
  './icons/192.png',
  './icons/512.png',
];
const files = new Set(paths.map((path) => new URL(path, self.registration.scope).href));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(version).then((cache) => cache.addAll([...files].map(url => new Request(url, { cache: "reload" })))));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key.startsWith(prefix) && key !== version).map((key) => caches.delete(key)),
        ),
      ),
  );
});
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || !files.has(req.url) || req.headers.has('Authorization')) return;
  event.respondWith(
    fetch(req, { cache: "no-cache" }).catch(async () => {
      const cache = await caches.open(version);
      return (await cache.match(req)) || Response.error();
    }),
  );
});
