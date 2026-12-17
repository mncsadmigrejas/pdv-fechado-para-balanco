/* Comunicação com a planilha (Google Apps Script) — usado pelo PDV e pelo Admin */
(function () {
  var C = window.PDV_CONFIG || {};
  var qs = new URLSearchParams(location.search);
  // Permite configurar por link: ?api=...&chave=...  (fica salvo no aparelho)
  if (qs.get('api')) localStorage.setItem('pdv_api', qs.get('api'));
  if (qs.get('chave')) localStorage.setItem('pdv_chave', qs.get('chave'));
  if (qs.get('api') || qs.get('chave')) history.replaceState(null, '', location.pathname);

  function url() { return (localStorage.getItem('pdv_api') || C.API_URL || '').trim(); }
  function chave() { return (localStorage.getItem('pdv_chave') || C.CHAVE || '').trim(); }

  function comTempo(p, ms) {
    return Promise.race([p, new Promise(function (_, rej) { setTimeout(function () { rej(new Error('Tempo esgotado')); }, ms); })]);
  }

  async function get(action, params) {
    if (!url()) throw new Error('SEM_SERVIDOR');
    var u = new URL(url());
    u.searchParams.set('action', action);
    u.searchParams.set('chave', chave());
    Object.keys(params || {}).forEach(function (k) { u.searchParams.set(k, params[k]); });
    var r = await comTempo(fetch(u.toString(), { method: 'GET' }), 20000);
    var j = await r.json();
    if (!j.ok) throw new Error(j.erro || 'Erro no servidor');
    return j;
  }

  async function post(body) {
    if (!url()) throw new Error('SEM_SERVIDOR');
    body = Object.assign({ chave: chave() }, body);
    // text/plain evita a verificação CORS extra (preflight) do Apps Script
    var r = await comTempo(fetch(url(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) }), 25000);
    var j = await r.json();
    if (!j.ok) { var e = new Error(j.erro || 'Erro no servidor'); e.servidor = true; throw e; }
    return j;
  }

  function brl(n) { return (Number(n) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
  function hojeISO(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function precoUnit(p, q) { return q >= 3 ? p.preco3 : (q === 2 ? p.preco2 : p.preco1); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function toast(msg, tipo) {
    var t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
    t.className = 'toast show ' + (tipo || '');
    t.textContent = msg;
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.className = 'toast'; }, 3200);
  }

  window.API = { url: url, chave: chave, get: get, post: post, brl: brl, hojeISO: hojeISO, precoUnit: precoUnit, esc: esc, toast: toast,
    configurar: function (u, k) { localStorage.setItem('pdv_api', u.trim()); if (k != null) localStorage.setItem('pdv_chave', k.trim()); } };

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  }
})();
