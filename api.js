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

  // Busca com tempo limite: se estourar, cancela de verdade a conexão (não deixa pedidos pendurados)
  function buscar(u, opts, ms) {
    var ctrl = window.AbortController ? new AbortController() : null;
    var t = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms);
    return fetch(u, Object.assign({}, opts, ctrl ? { signal: ctrl.signal } : {}))
      .catch(function (e) { throw new Error(e && e.name === 'AbortError' ? 'Tempo esgotado' : 'Sem conexão'); })
      .finally(function () { clearTimeout(t); });
  }

  async function get(action, params) {
    if (!url()) throw new Error('SEM_SERVIDOR');
    var u = new URL(url());
    u.searchParams.set('action', action);
    u.searchParams.set('chave', chave());
    Object.keys(params || {}).forEach(function (k) { u.searchParams.set(k, params[k]); });
    var r = await buscar(u.toString(), { method: 'GET' }, 30000);
    var j = await r.json();
    if (!j.ok) throw new Error(j.erro || 'Erro no servidor');
    return j;
  }

  async function post(body) {
    if (!url()) throw new Error('SEM_SERVIDOR');
    body = Object.assign({ chave: chave() }, body);
    // text/plain evita a verificação CORS extra (preflight) do Apps Script
    var r = await buscar(url(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) }, 40000);
    var j;
    try { j = await r.json(); } catch (x) { throw new Error('Servidor ocupado'); } // página de erro do Google = momentâneo
    if (!j.ok) {
      var e = new Error(j.erro === 'OCUPADO' ? 'Servidor ocupado' : (j.erro || 'Erro no servidor'));
      if (!j.tentarDeNovo) e.servidor = true; // erros momentâneos são tratados como falta de internet: tenta de novo sozinho
      throw e;
    }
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
    lerFaixas: lerFaixas, maxParcelas: maxParcelas, ehCredito: ehCredito,
    textoDividido: textoDividido, partesPagamento: partesPagamento, somarPorForma: somarPorForma, valorBR: valorBR,
    configurar: function (u, k) { localStorage.setItem('pdv_api', u.trim()); if (k != null) localStorage.setItem('pdv_chave', k.trim()); } };

  /* ---------- Zoom travado (o iPhone ignora o user-scalable=no) ---------- */
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (ev) {
    document.addEventListener(ev, function (e) { e.preventDefault(); }, { passive: false });
  });
  document.addEventListener('touchmove', function (e) { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });
  var ultimoToque = 0;
  document.addEventListener('touchend', function (e) {
    var agora = Date.now();
    if (agora - ultimoToque < 320 && !(e.target.closest && e.target.closest('input, textarea, select'))) e.preventDefault();
    ultimoToque = agora;
  }, { passive: false });
  // No computador: Ctrl + rodinha do mouse e Ctrl +/-
  window.addEventListener('wheel', function (e) { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
  window.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '0'].indexOf(e.key) >= 0) e.preventDefault();
  });

  /* ---------- Parcelamento no crédito ---------- */
  // Regra padrão: a partir de R$ 150, em 2x ou 3x sem juros (pode ser trocada na aba Config)
  var FAIXAS_PARCELAS_PADRAO = [[150, 3]];
  function lerFaixas(txt) {
    if (!txt) return FAIXAS_PARCELAS_PADRAO;
    var f = String(txt).split(/[,;]/).map(function (p) {
      var m = p.replace(/R\$|\s/g, '').replace(',', '.').split(/[:=x]/i);
      return [Number(m[0]), parseInt(m[1], 10)];
    }).filter(function (x) { return x[0] > 0 && x[1] > 1; }).sort(function (a, b) { return a[0] - b[0]; });
    return f.length ? f : FAIXAS_PARCELAS_PADRAO;
  }
  function maxParcelas(total, faixas) {
    var n = 1;
    (faixas || FAIXAS_PARCELAS_PADRAO).forEach(function (f) { if (total + 0.004 >= f[0]) n = Math.max(n, f[1]); });
    return n;
  }
  function ehCredito(p) { return /cr[eé]dito/i.test(String(p || '')); }

  /* ---------- Pagamento dividido em 2 formas ----------
   * Gravado como texto: "Dinheiro R$ 50,00 + Cartão de crédito R$ 19,90"
   * (o servidor guarda o texto como está; os totais por forma separam os valores) */
  function textoDividido(f1, v1, f2, v2) { return f1 + ' ' + brl(v1) + ' + ' + f2 + ' ' + brl(v2); }
  function valorBR(s) { return Number(String(s).replace(/[^\d,]/g, '').replace(',', '.')) || 0; }
  function partesPagamento(pag) {
    var m = String(pag || '').match(/^(.+?)\s+R\$\s*([\d.]+,\d{2})\s+\+\s+(.+?)\s+R\$\s*([\d.]+,\d{2})$/);
    if (!m) return null;
    return [[m[1].trim(), valorBR(m[2])], [m[3].trim(), valorBR(m[4])]];
  }
  /** Recebe {forma: valor} (formas podem ser divididas) e devolve o total por forma simples */
  function somarPorForma(obj) {
    var out = {};
    Object.keys(obj || {}).forEach(function (k) {
      var v = Number(obj[k]) || 0, p = partesPagamento(k);
      if (!p) { out[k] = Math.round(((out[k] || 0) + v) * 100) / 100; return; }
      var soma = p[0][1] + p[1][1] || 1;
      p.forEach(function (x) { out[x[0]] = Math.round(((out[x[0]] || 0) + v * x[1] / soma) * 100) / 100; });
    });
    return out;
  }

  /* ---------- Instalar na tela de início ---------- */
  var promptInstalar = null;
  var ua = navigator.userAgent || '';
  var ehIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var ehAndroid = /Android/i.test(ua);
  function instalado() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  }
  function atualizarBotoes() {
    var mostrar = !instalado() && (ehIOS || ehAndroid || !!promptInstalar);
    document.querySelectorAll('[data-instalar]').forEach(function (el) { el.classList.toggle('oculto', !mostrar); });
  }
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); promptInstalar = e; atualizarBotoes(); });
  window.addEventListener('appinstalled', function () { promptInstalar = null; atualizarBotoes(); toast('App instalado! Agora é só abrir pelo ícone na tela de início.', 'ok'); });

  var ICONE_COMPARTILHAR = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0a84ff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-5px"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';
  var ICONE_MAIS = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:-5px"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8M8 12h8"/></svg>';

  function passoAPasso(html) {
    var m = document.getElementById('modalInstalar');
    if (!m) {
      m = document.createElement('div'); m.id = 'modalInstalar'; m.className = 'modal';
      m.addEventListener('click', function (e) { if (e.target === m) m.classList.add('oculto'); });
      document.body.appendChild(m);
    }
    m.innerHTML = '<div class="folha">' + html + '<button class="btn vermelho bloco" style="margin-top:16px" id="fecharInstalar">Entendi</button></div>';
    m.classList.remove('oculto');
    document.getElementById('fecharInstalar').onclick = function () { m.classList.add('oculto'); };
  }

  async function instalar() {
    if (instalado()) return toast('O app já está instalado neste aparelho', 'ok');
    if (promptInstalar) {
      promptInstalar.prompt();
      var r = await promptInstalar.userChoice.catch(function () { return {}; });
      promptInstalar = null; atualizarBotoes();
      if (r && r.outcome === 'accepted') toast('Instalando…', 'ok');
      return;
    }
    var nome = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    nome = nome ? nome.content : 'o app';
    var titulo = '<span class="sobre">Instalar</span><h2 class="titulo" style="font-size:32px;margin:6px 0 14px">' + nome + ' na tela de início</h2>';
    var passo = function (n, t) { return '<div style="display:flex;gap:12px;align-items:flex-start;margin:12px 0"><b style="flex:none;width:28px;height:28px;border-radius:50%;background:#111;color:#fff;display:grid;place-items:center;font-size:14px">' + n + '</b><div style="padding-top:3px;line-height:1.45">' + t + '</div></div>'; };
    if (ehIOS) {
      var naoSafari = /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
      passoAPasso(titulo +
        passo(1, 'Toque no botão <b>Compartilhar</b> ' + ICONE_COMPARTILHAR + (naoSafari ? ' (no Chrome do iPhone ele fica na barra de endereço, no alto)' : ' na barra do Safari (embaixo ou no alto da tela)') + '.') +
        passo(2, 'Role a lista e toque em <b>Adicionar à Tela de Início</b> ' + ICONE_MAIS + '.') +
        passo(3, 'Toque em <b>Adicionar</b>. O ícone com a capa do livro aparece na sua tela de início.') +
        '<p class="pequeno">Depois disso, abra sempre pelo ícone: o app funciona sem internet e não perde vendas guardadas. Se estiver numa aba anônima, saia dela antes.</p>');
    } else if (ehAndroid) {
      passoAPasso(titulo +
        passo(1, 'Toque no menu <b>⋮</b> do navegador (canto de cima, à direita).') +
        passo(2, 'Toque em <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.') +
        passo(3, 'Confirme em <b>Instalar</b>. O ícone com a capa do livro aparece na tela inicial.') +
        '<p class="pequeno">Use o Google Chrome para a melhor experiência.</p>');
    } else {
      passoAPasso(titulo + '<p>No computador, use o Chrome ou o Edge: clique no ícone de instalar que aparece na barra de endereço, ou no menu ⋮ &gt; <b>Instalar</b>.</p>');
    }
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-instalar]');
    if (b && !e.target.closest('[data-fechar-instalar]')) { e.preventDefault(); instalar(); }
  });
  window.Instalar = { instalado: instalado, ehIOS: ehIOS, atualizar: atualizarBotoes, abrir: instalar };
  document.addEventListener('DOMContentLoaded', atualizarBotoes);
  atualizarBotoes();

  /* ---------- Valores em R$ ocultos ----------
   * Os valores aparecem como "R$ ••••". O botão de olho (ou um toque no valor)
   * mostra todos por 20 segundos; outro toque esconde de novo. */
  var OLHO = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  var OLHO_OFF = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-2.6 3.6"/><path d="M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M2 2l20 20"/></svg>';
  var timerSigilo = null;
  function vendo() { return document.documentElement.classList.contains('ver-valores'); }
  function pintarOlhos() {
    var v = vendo();
    document.querySelectorAll('.olho').forEach(function (b) {
      b.innerHTML = v ? OLHO : OLHO_OFF;
      b.setAttribute('aria-label', v ? 'Esconder valores' : 'Mostrar valores');
      b.setAttribute('aria-pressed', v ? 'true' : 'false');
    });
  }
  function alternarValores(mostrar) {
    document.documentElement.classList.toggle('ver-valores', mostrar);
    clearTimeout(timerSigilo);
    if (mostrar) timerSigilo = setTimeout(function () { alternarValores(false); }, 20000);
    pintarOlhos();
  }
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('.sigilo, .olho')) return;
    e.preventDefault(); e.stopPropagation();
    alternarValores(!vendo());
  }, true);
  document.addEventListener('visibilitychange', function () { if (document.hidden) alternarValores(false); });
  document.addEventListener('DOMContentLoaded', pintarOlhos);
  /* ---------- Barra (matriz) x Filiais ---------- */
  API.ehBarra = function (n) { return /barra/i.test(String(n || '')); };
  API.nomeFilial = function (n) { return API.ehBarra(n) ? 'Barra' : n; };

  API.sigilo = function (html) { return '<span class="sigilo"><span class="sig-v">' + html + '</span><span class="sig-m">R$ ••••</span></span>'; };
  API.olho = function () { return '<button type="button" class="olho"></button>'; };
  API.pintarOlhos = pintarOlhos;

  if ('serviceWorker' in navigator) {
    var tinhaVersao = !!navigator.serviceWorker.controller;
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
    // Quando uma versão nova do app fica pronta, oferece recarregar (sem interromper uma venda)
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!tinhaVersao || document.getElementById('barraAtualizar')) return;
      var b = document.createElement('button');
      b.id = 'barraAtualizar'; b.type = 'button';
      b.textContent = 'Nova versão do app pronta · toque para atualizar';
      b.style.cssText = 'position:fixed;top:calc(env(safe-area-inset-top) + 8px);left:50%;transform:translateX(-50%);z-index:70;background:#111;color:#fff;border:0;border-radius:999px;padding:10px 16px;font:600 14px Inter,system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.2)';
      b.onclick = function () { location.reload(); };
      document.body.appendChild(b);
    });
  }
})();
