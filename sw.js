/* เปลี่ยนเลขเวอร์ชันทุกครั้งที่อัปไฟล์ใหม่ */
const V = 'planner-b6cddda6', FILES = ["./", "fonts.css", "ibm-plex-sans-thai-thai-400.woff2", "ibm-plex-sans-thai-thai-500.woff2", "ibm-plex-sans-thai-thai-600.woff2", "icon-180.png", "icon-192.png", "icon-512.png", "icon-mask.png", "index.html", "inter-latin-400.woff2", "inter-latin-500.woff2", "inter-latin-600.woff2", "manifest.webmanifest", "store.js"];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('planner-') && x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(V).then(c => c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
