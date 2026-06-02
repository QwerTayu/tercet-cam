const FFMPEG_CACHE = 'ffmpeg-v1';
const FFMPEG_URLS = ['/ffmpeg/ffmpeg-core.js', '/ffmpeg/ffmpeg-core.wasm'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(FFMPEG_CACHE).then((cache) => cache.addAll(FFMPEG_URLS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== FFMPEG_CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // ffmpeg バイナリは Cache First
  if (FFMPEG_URLS.some((u) => url.pathname === u)) {
    event.respondWith(
      caches.match(event.request).then((cached) => cached || fetch(event.request))
    );
    return;
  }

  // その他は Network First（PWA の基本動作のみ）
});
