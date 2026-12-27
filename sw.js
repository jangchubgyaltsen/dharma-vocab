/* 离线缓存：程序文件和词表都先用手机里存好的，有网时在后台更新，下次打开生效。
   只存成功的回应，网站出错时不会盖掉好的内容。改动程序或词表后把 VERSION 加一。 */
var VERSION = 'dv-v38';
var FONTS = 'dv-fonts'; // 字体单独存，换版本时保留
var SHELL = ['./', 'index.html', 'style.css', 'app.js', 'vendor/ts-fsrs-5.4.2.umd.js', 'manifest.webmanifest',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'data/words.json', 'data/difficulty.json'];

self.addEventListener('install', function (e) {
  // cache: 'reload' 跳过浏览器自己的缓存，避免新版本里混进旧文件
  var reqs = SHELL.map(function (u) { return new Request(u, { cache: 'reload' }); });
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(reqs); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== VERSION && k !== FONTS; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  var sameOrigin = url.origin === self.location.origin;
  var isFont = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!sameOrigin && !isFont) return;
  var store = isFont ? FONTS : VERSION;
  var net = fetch(req).then(function (res) {
    if (!res.ok) return res;
    var copy = res.clone();
    return caches.open(store).then(function (c) { return c.put(req, copy); }).catch(function () {}).then(function () { return res; });
  });
  e.waitUntil(net.catch(function () {}));
  e.respondWith(caches.open(store).then(function (c) { return c.match(req, { ignoreSearch: !isFont }); }).then(function (hit) { return hit || net; }));
});
