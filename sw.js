// Service worker: always load the latest version of the game.
//
// GitHub Pages tells browsers to cache files for 10 minutes, so after a deploy a device could
// run old files, or a mix of old and new ones. This worker fetches the game's own files from
// the network every time, bypassing the browser cache, and keeps a copy as a fallback so the
// game still opens offline (local modes; online play needs the internet anyway).
//
// Only same-origin GET requests are handled. Other requests (the PeerJS library on unpkg, the
// PeerJS server) go to the network untouched.

const CACHE = 'reaction-lights-offline';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  e.respondWith(
    (async () => {
      try {
        // Fetch by URL: a navigation Request can't be re-used with new options.
        const net = await fetch(req.url, { cache: 'no-store', credentials: 'same-origin' });
        // Replace the server's "cache for 10 minutes" header: otherwise Chrome's in-memory cache
        // reuses old scripts on reload without even asking this worker.
        const headers = new Headers(net.headers);
        headers.set('Cache-Control', 'no-cache');
        const res = new Response(net.body, { status: net.status, statusText: net.statusText, headers });
        if (res.ok) {
          const cache = await caches.open(CACHE);
          cache.put(req.url, res.clone());
        }
        return res;
      } catch (err) {
        const cached = await caches.match(req.url);
        if (cached) return cached;
        throw err;
      }
    })()
  );
});
