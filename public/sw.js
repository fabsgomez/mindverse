// Service worker: guarda la app en caché para que funcione sin conexión.
// Solo toca archivos de este mismo sitio; nunca intercepta Wikipedia ni otros servicios.
const CACHE = 'mindverse-app';

// Al instalar: lee index.html y fonts.css para guardar todos los archivos que necesita la app
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const html = await (await fetch('./', { cache: 'no-cache' })).text();
    const assets = [...html.matchAll(/(?:href|src)="((?:css|js)\/[^"]+)"/g)].map((m) => m[1]);
    const fontsCss = assets.find((a) => a.startsWith('css/fonts.css'));
    let fonts = [];
    if (fontsCss) fonts = [...(await (await fetch(fontsCss)).text()).matchAll(/url\(\.\.\/(fonts\/[^)]+)\)/g)].map((m) => m[1]);
    await cache.addAll(['./', ...assets, ...fonts]);
    self.skipWaiting();
  })().catch(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // Páginas: primero la red (para tener la última versión); sin conexión, la copia guardada
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./', copy)); return res; })
      .catch(() => caches.match('./')));
    return;
  }
  // Archivos de la app: la copia guardada al instante y se actualiza en segundo plano
  event.respondWith(caches.open(CACHE).then(async (cache) => {
    const hit = await cache.match(req);
    const net = fetch(req).then(async (res) => {
      if (res.ok) {
        // Borra versiones anteriores del mismo archivo (cambia solo el ?v=)
        for (const k of await cache.keys()) { const u = new URL(k.url); if (u.pathname === url.pathname && u.search !== url.search) cache.delete(k); }
        cache.put(req, res.clone());
      }
      return res;
    }).catch(() => hit);
    return hit || net;
  }));
});
