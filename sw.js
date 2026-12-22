const CACHE = 'meradarzi-v4';
const CORE = ['/', '/manifest.json', '/icon-192.png', '/icon-512.png'].concat(
  ['hero', 'fabric', 'login', 'worker', 'ladies', 'gents', 'body_f', 'body_m', 'su_f', 'su_m', 'bt_f', 'bt_m', 'nk_f', 'nk_m', 'ac_f'].map(n => '/img/' + n + '.webp'));
// Pinned-version files that never change once fetched, so the saved copy is always right.
const CDN = ['fonts.gstatic.com', 'www.gstatic.com', 'cdnjs.cloudflare.com', 'cdn.jsdelivr.net'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(CORE.map(u => c.add(u).catch(() => {})))));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== 'md-due').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const save = (req, res) => {
  if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
  return res;
};
const cacheFirst = req => caches.match(req).then(hit => hit || fetch(req).then(res => save(req, res)));

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  if (url.origin === location.origin) {
    if (url.searchParams.has('cv')) return; // version check must always reach the server
    if (url.pathname.startsWith('/img/')) return e.respondWith(cacheFirst(req));
    if (req.mode === 'navigate') {
      // Fresh page when the network answers in time, saved page on slow or no internet.
      const net = fetch(req).then(res => save('/', res));
      const slow = new Promise(r => setTimeout(r, 2500)).then(() => caches.match('/')).then(hit => hit || net);
      e.waitUntil(net.catch(() => {}));
      return e.respondWith(Promise.race([net, slow]).catch(() => caches.match('/')));
    }
    return e.respondWith(fetch(req).then(res => save(req, res)).catch(() => caches.match(req)));
  }
  if (CDN.includes(url.hostname)) return e.respondWith(cacheFirst(req));
  if (url.hostname === 'fonts.googleapis.com') return e.respondWith(caches.match(req).then(hit => {
    const net = fetch(req).then(res => save(req, res));
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
    return net;
  }));
});

// Due-today and late order reminders. Android runs this from time to time for the installed app.
async function dueCheck() {
  const c = await caches.open('md-due'), res = await c.match('/__due');
  if (!res) return;
  const d = await res.json(), now = new Date(), h = now.getHours();
  if (h < 7) return;
  const td = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  const slot = td + (h >= 17 ? 'pm' : 'am'), last = await c.match('/__last');
  if (last && (await last.text()) === slot) return;
  const show = (k, tpl, l) => l.length && self.registration.showNotification(tpl.replace('{n}', l.length), {
    body: l.slice(0, 5).map(x => x[1]).join(', ') + (l.length > 5 ? ' +' + (l.length - 5) : ''), tag: 'md-' + k, icon: '/icon-192.png', data: { f: k }
  });
  await show('td', d.td, d.l.filter(x => x[0] === td));
  await show('late', d.lt, d.l.filter(x => x[0] < td));
  await c.put('/__last', new Response(slot));
}
self.addEventListener('periodicsync', e => { if (e.tag === 'md-due') e.waitUntil(dueCheck()); });
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const f = (e.notification.data || {}).f === 'late' ? 'late' : 'td';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const open = cs[0];
    if (open) { open.postMessage({ due: f }); return open.focus(); }
    return self.clients.openWindow('/?due=' + f);
  }));
});
