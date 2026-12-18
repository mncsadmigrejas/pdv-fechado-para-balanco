/* Guarda o app no aparelho: abre na hora (mesmo sem internet) e se atualiza em segundo plano */
var VERSAO = 'pdv-v12';
var ARQUIVOS = ['./', './index.html', './admin.html', './style.css', './config.js', './api.js', './app.js', './admin.js',
  './capa.jpg', './mockup.jpg', './manifest.json', './manifest-admin.json', './fontes/anton.woff2', './fontes/inter.woff2',
  './icons/icon-192.png', './icons/admin-192.png', './icons/favicon.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSAO).then(function (c) { return c.addAll(ARQUIVOS); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== VERSAO; }).map(function (k) { return caches.delete(k); })); })
    .then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  // Servidor da planilha: sempre direto pela internet
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // Cópia do aparelho primeiro (abre na hora); busca a versão nova em segundo plano para a próxima abertura
  e.respondWith(caches.open(VERSAO).then(function (cache) {
    return cache.match(e.request, { ignoreSearch: true }).then(function (guardado) {
      var daRede = fetch(e.request).then(function (r) {
        if (r && r.ok) cache.put(e.request, r.clone());
        return r;
      }).catch(function () { return guardado; });
      if (guardado) { e.waitUntil(daRede); return guardado; }
      return daRede;
    });
  }));
});
