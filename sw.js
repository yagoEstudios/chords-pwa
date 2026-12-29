// Con red: siempre la última versión (y se guarda). Sin red: la copia guardada.
const CACHE = 'chords';
const FILES = ['./', 'style.css', 'manifest.json', 'icons/icon-192.png', 'icons/icon-512.png',
  'fonts/londrina.woff2', 'fonts/londrina-light.woff2', 'fonts/hand-pdf.z', 'fonts/alegreya.woff2', 'fonts/courier.woff2',
  'js/app.js', 'js/core.js', 'js/data.js', 'js/draw.js', 'js/highlight.js', 'js/player.js', 'js/sounds.js'];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(async c => {
    await c.addAll([...FILES, 'songs/index.json']);
    const songs = await (await c.match('songs/index.json')).json();
    await c.addAll(songs.map(s => 'songs/' + encodeURIComponent(s.file)));
  }));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {      // sin esto, GitHub Pages deja 10 min la versión vieja
    if (r.ok) {
      const copy = r.clone();
      e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy)));
    }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
