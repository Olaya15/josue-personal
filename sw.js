// Solo recursos públicos. No interceptar Supabase, credenciales, consultas o exportaciones.
const prefix = 'josue-system:' + self.registration.scope + ':';
const version = prefix + '0.2.1';
const paths = [
  './',
  './index.html',
  './style.css',
  './stats.css',
  './horizon.svg',
  './mark.svg',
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
  event.waitUntil(caches.open(version).then((cache) => cache.addAll([...files])));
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
    fetch(req).catch(async () => {
      const cache = await caches.open(version);
      return (await cache.match(req)) || Response.error();
    }),
  );
});
