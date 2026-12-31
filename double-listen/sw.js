// 앱 화면을 기기에 담아 두고, 다른 앱에서 '공유'로 보낸 녹음을 받는다.
const V = 'dl-v24', FILES = ['./', 'index.html', 'style.css', 'app.js', 'core.js', 'notes.js', 'doc.js', 'doc.css', 'mp4.js', 'audio.js', 'gemini.js', 'store.js', 'about.js', 'glossary.txt', 'fonts/Pretendard-Regular.woff2', 'fonts/Pretendard-SemiBold.woff2', 'fonts/Pretendard-Bold.woff2', 'enc-worker.js', 'vendor/lamejs.iife.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('dl-') && n !== V && n !== 'dl-shared').map(n => caches.delete(n)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (u.origin !== location.origin) return;
  if (e.request.method === 'POST' && u.pathname.endsWith('/share')) {
    e.respondWith((async () => {
      const f = (await e.request.formData()).get('audio'), c = await caches.open('dl-shared');
      if (f) await c.put('shared', new Response(f, { headers: { 'x-name': encodeURIComponent(f.name), 'content-type': f.type || 'audio/mp4' } }));
      return Response.redirect('./?shared=1', 303);
    })()); return;
  }
  if (e.request.method !== 'GET') return;
  // 새 버전을 먼저 받고, 연결이 없으면 담아 둔 것을 쓴다
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(V).then(c => c.put(e.request, k)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
