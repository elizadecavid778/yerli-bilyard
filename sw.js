// Əvvəlcə şəbəkə, internet yoxdursa yadda saxlanmış nüsxə.
// Yeni versiya yerləşdirəndə CACHE nömrəsini və index.html-dəki ?v= nömrələrini eyni ədədə artır.
const CACHE = 'bilyard-10';
const FILES = ['./', 'style.css', 'config.js', 'core.js', 'profile.js', 'fx.js', 'app.js', 'chat.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())
));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('bilyard-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('/health')) return;
  // no-cache: brauzerin yadındakı köhnə fayl yeni versiya ilə qarışmasın
  e.respondWith(fetch(e.request.mode === 'navigate' ? e.request.url : e.request, { cache: 'no-cache' })
    .then(res => {
      if (res.ok && !url.search) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
      return res;
    })
    .catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || (e.request.mode === 'navigate' ? caches.match('./') : Response.error())));
});