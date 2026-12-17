// Minimal network-first service worker to ensure Chrome Android PWA (WebAPK) installability
// without interfering with Firestore real-time connections or live app updates.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  // Pass through to network so data and app code are always fresh
  event.respondWith(fetch(event.request));
});
