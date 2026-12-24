const CACHE = 'family-wordle-v1';
const SHELL = ['./', './index.html', './style.css', './app.js', './words.js', './qrcode.min.js', './manifest.json', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('family-wordle-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/data/daily.json')) {
    event.respondWith(fetch(event.request, {cache: 'no-store'}).then(async response => {
      if (response.ok) {
        try { await (await caches.open(CACHE)).put(event.request, response.clone()); }
        catch (error) { console.error('Could not cache daily puzzle:', error); }
      }
      return response;
    }).catch(() => caches.match(event.request)));
    return;
  }
  if (!url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  event.respondWith(fetch(event.request).then(async response => {
    if (response.ok) {
      try { await (await caches.open(CACHE)).put(event.request, response.clone()); }
      catch (error) { console.error('Could not cache app asset:', error); }
    }
    return response;
  }).catch(() => caches.match(event.request)));
});
