// Guarda la app en el teléfono para que abra sin internet.
// Al cambiar cualquier archivo hay que subir este número.
const V = 'mi-estudio-6';
const ARCHIVOS = ['./', 'index.html', 'style.css', 'app.js', 'linea.js', 'mas.js', 'rec.js', 'enc.js', 'tono.js', 'lame.min.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(ARCHIVOS.map(a => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('mi-estudio-') && x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
