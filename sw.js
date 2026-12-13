// Service worker: lets Reps open without a connection.
// App files: network first (updates show at once), the cached copy when offline
// or when the network takes too long. Library and fonts: cached copy first.
// Supabase requests are not touched; trainings are kept by js/data/sync.js.
const CACHE = 'reps-v1';
const IMAGES = 'reps-images-v1'; // exercise images: a new upload gets a new path, so a copy never goes stale
const SLOW_MS = 4000;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) event.respondWith(networkFirst(req));
  else if (url.hostname.endsWith('.supabase.co') && url.pathname.includes('/storage/v1/object/')) event.respondWith(image(req, url));
  else if (['cdn.jsdelivr.net', 'cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname)) event.respondWith(cacheFirst(req));
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  // no-cache: ask the server whether the file changed (cheap when it did not), instead of
  // trusting the browser's copy, which GitHub Pages lets it keep for 10 minutes.
  const fresh = req.mode === 'navigate' ? fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(req, { cache: 'no-cache' });
  const fromNetwork = fresh.then(res => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  });
  const slow = new Promise(resolve => setTimeout(resolve, SLOW_MS));
  try {
    return await Promise.race([fromNetwork, slow.then(async () => (await cached(cache, req)) ?? fromNetwork)]);
  } catch (error) {
    const hit = await cached(cache, req);
    if (hit) return hit;
    throw error;
  }
}

async function cached(cache, req) {
  return (await cache.match(req, { ignoreSearch: true }))
    ?? (req.mode === 'navigate' ? (await cache.match('./')) ?? (await cache.match('index.html')) : undefined);
}

/** Exercise images: downloaded once per phone, then served from its copy (keyed without the signature). */
async function image(req, url) {
  const cache = await caches.open(IMAGES);
  const key = url.origin + url.pathname.replace('/object/sign/', '/object/');
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(key, res.clone());
  return res;
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
  return res;
}
