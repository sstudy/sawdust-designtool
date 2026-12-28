// Keeps the shopping list page so that it opens with no signal (chunk 228c). It answers for the page's own
// files and for nothing else on the site: its scope is the folder it is served from.
//
// VERSION is worked from index.html and list.js, and a test holds it: a changed page that keeps its old
// VERSION would never reach a phone that has the page. The README says how to renew it.

const VERSION = '8a3c1f25';
const PREFIX = 'sawdust-list-';
const CACHE = PREFIX + VERSION;
const FILES = ['./', './list.js'];

const addressOf = (file) => new URL(file, self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE)
    .then((cache) => cache.addAll(FILES.map((file) => new Request(addressOf(file), { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  // The site's other pages share this storage, so only this page's own old copies go.
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const asked = event.request.url.split(/[?#]/)[0].replace(/\/index\.html$/, '/');
  const file = FILES.map(addressOf).find((address) => address === asked);
  if (event.request.method !== 'GET' || !file) return;

  event.respondWith(caches.open(CACHE)
    .then((cache) => cache.match(file))
    .then((kept) => kept || fetch(event.request)));
});
