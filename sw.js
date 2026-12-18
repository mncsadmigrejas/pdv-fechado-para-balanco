/* Guarda o app no aparelho para abrir mesmo sem internet */
var VERSAO = 'pdv-v9';
var ARQUIVOS = ['./', './index.html', './admin.html', './style.css', './config.js', './api.js', './app.js', './admin.js',
  './capa.jpg', './mockup.jpg', './manifest.json', './manifest-admin.json', './icons/icon-192.png', './icons/favicon.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSAO).then(function (c) { return c.addAll(ARQUIVOS); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== VERSAO; }).map(function (k) { return caches.delete(k); })); })
    .then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.hostname.indexOf('script.google') >= 0 || u.hostname.indexOf('googleusercontent') >= 0) return;
  // Rede primeiro (pega atualizações); sem internet, usa o que está guardado
  e.respondWith(fetch(e.request).then(function (r) {
    if (r && r.ok && (u.origin === location.origin || u.hostname.indexOf('fonts.') >= 0)) {
      var copia = r.clone(); caches.open(VERSAO).then(function (c) { c.put(e.request, copia); });
    }
    return r;
  }).catch(function () { return caches.match(e.request, { ignoreSearch: true }); }));
});
