/* PDV — Fechado Para Balanço */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var brl = API.brl, esc = API.esc;
  var PAD = window.PDV_CONFIG.padrao;

  var ls = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };

  var cfg = ls.get('pdv_config', null) || { filiais: PAD.filiais, produtos: PAD.produtos, pagamentos: PAD.pagamentos, alertaEstoque: PAD.alertaEstoque, saldos: {} };
  var sessao = ls.get('pdv_sessao', null);
  var carrinho = {};
  var pagamento = '';
  var parcelas = 1;
  var dividir = false, pag2 = '';
  var sincronizando = false;
  var dispositivo = ls.get('pdv_disp', null);
  if (!dispositivo) { dispositivo = 'D' + Math.random().toString(36).slice(2, 7).toUpperCase(); ls.set('pdv_disp', dispositivo); }

  var ICONES = {
    'pix': '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.6 8.3 6.3c.9 0 1.7.3 2.3 1L12 8.6l1.4-1.4c.6-.6 1.5-1 2.3-1L12 2.6zm-6.9 5.2L2.6 10.3a2.4 2.4 0 0 0 0 3.4l2.5 2.5h2.1c.5 0 .9-.2 1.3-.5l1.9-1.9c.9-.9 2.3-.9 3.2 0l1.9 1.9c.3.3.8.5 1.3.5h1.1l2.5-2.5a2.4 2.4 0 0 0 0-3.4l-2.5-2.5h-1.1c-.5 0-.9.2-1.3.5l-1.9 1.9c-.9.9-2.3.9-3.2 0L8.5 8.3c-.3-.3-.8-.5-1.3-.5H5.1zM12 15.4l-1.4 1.4c-.6.6-1.5 1-2.3 1l3.7 3.7 3.7-3.7c-.9 0-1.7-.3-2.3-1L12 15.4z"/></svg>',
    'dinheiro': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/></svg>',
    'cartao': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/></svg>'
  };
  function icone(p) { var s = p.toLowerCase(); return s.indexOf('pix') >= 0 ? ICONES.pix : (s.indexOf('dinheiro') >= 0 ? ICONES.dinheiro : ICONES.cartao); }

  /* ---------- Entrada ---------- */
  function montarFiliais() {
    var sel = $('selFilial'), atual = sel.value || (sessao && sessao.filial) || ls.get('pdv_ultFilial', '');
    sel.innerHTML = '<option value="">Escolha a Barra ou a filial…</option>' + cfg.filiais.slice().sort(function (a, b) { return API.ehBarra(b) - API.ehBarra(a); }).map(function (f) { return '<option value="' + esc(f) + '">' + esc(API.nomeFilial(f)) + '</option>'; }).join('');
    if (atual) sel.value = atual;
    $('inpNome').value = $('inpNome').value || ls.get('pdv_ultNome', '');
    preencherCodigo();
  }
  function codigosSalvos() { return ls.get('pdv_codigos', {}); }
  function preencherCodigo() { var c = codigosSalvos()[$('selFilial').value]; $('inpCodigo').value = c || ''; }
  $('selFilial').addEventListener('change', preencherCodigo);
  function msgErro(e) { return String(e && e.message || e).replace(/^CODIGO:\s*/, ''); }
  function ehErroCodigo(e) { return /^CODIGO:/.test(String(e && e.message || '')); }

  function mostrarEntrada() {
    montarFiliais();
    $('telaEntrada').classList.remove('oculto');
    $('telaApp').classList.add('oculto');
  }

  $('btnEntrar').onclick = async function () {
    var f = $('selFilial').value, n = $('inpNome').value.trim().replace(/\s+/g, ' '), cod = $('inpCodigo').value.replace(/\s/g, '');
    if (!f) return API.toast('Escolha a filial', 'erro');
    if (n.length < 2) return API.toast('Digite seu nome', 'erro');
    if (!cod) return API.toast('Digite o código da filial', 'erro');
    var btn = this; btn.disabled = true; btn.textContent = 'Conferindo…';
    try {
      if (API.url()) await API.post({ action: 'loginFilial', filial: f, codigo: cod });
    } catch (e) {
      btn.disabled = false; btn.textContent = 'Entrar';
      if (e.servidor) return API.toast(msgErro(e), 'erro');
      API.toast('Sem internet: o código será conferido depois', '');
    }
    btn.disabled = false; btn.textContent = 'Entrar';
    var cs = codigosSalvos(); cs[f] = cod; ls.set('pdv_codigos', cs);
    sessao = { filial: f, vendedor: n, codigo: cod, desde: new Date().toISOString() };
    ls.set('pdv_sessao', sessao); ls.set('pdv_ultFilial', f); ls.set('pdv_ultNome', n);
    abrirApp();
  };

  $('btnSair').onclick = function () {
    var pend = ls.get('pdv_fila', []).length;
    if (pend && !confirm('Há ' + pend + (pend === 1 ? ' venda que ainda não foi enviada' : ' vendas que ainda não foram enviadas') + ' para a planilha.\n\n' + (pend === 1 ? 'Ela continua guardada' : 'Elas continuam guardadas') + ' neste aparelho e ' + (pend === 1 ? 'sobe' : 'sobem') + ' quando houver internet. Não apague os dados do navegador nem desinstale o app até lá.\n\nTrocar de caixa mesmo assim?')) return;
    if (Object.keys(carrinho).some(function (k) { return carrinho[k] > (produtosAtivos().length === 1 ? 1 : 0); }) && !confirm('Descartar a venda em andamento?')) return;
    sessao = null; ls.set('pdv_sessao', null); mostrarEntrada();
  };

  $('btnServidor').onclick = function () {
    abrirModal('<h2 class="titulo" style="font-size:30px;margin-bottom:14px">Servidor</h2>' +
      '<p class="pequeno">Cole o endereço do App da Web (termina em <b>/exec</b>) e a chave do app. Normalmente isso já vem configurado.</p>' +
      '<label class="campo"><span>Endereço</span><input id="cfgUrl" class="input" value="' + esc(API.url()) + '" placeholder="https://script.google.com/macros/s/…/exec"></label>' +
      '<label class="campo"><span>Chave do app</span><input id="cfgChave" class="input" value="' + esc(API.chave()) + '"></label>' +
      '<div class="grid2"><button class="btn claro" data-fechar>Cancelar</button><button class="btn vermelho" id="cfgSalvar">Salvar</button></div>');
    $('cfgSalvar').onclick = function () { API.configurar($('cfgUrl').value, $('cfgChave').value); fecharModal(); carregarConfig(true); };
  };

  /* ---------- App ---------- */
  function abrirApp() {
    $('telaEntrada').classList.add('oculto');
    $('telaApp').classList.remove('oculto');
    $('lblFilial').textContent = API.nomeFilial(sessao.filial);
    // Na Barra (matriz) os textos dizem "Barra" em vez de "filial"
    document.querySelectorAll('.kpi small').forEach(function (el) {
      if (!el.dataset.orig) el.dataset.orig = el.textContent;
      el.textContent = API.ehBarra(sessao.filial) ? el.dataset.orig.replace(/na filial/i, 'na Barra') : el.dataset.orig;
    });
    $('lblNome').textContent = 'Caixa: ' + sessao.vendedor;
    novaVenda();
    trocarAba('venda');
    atualizarSinc();
    sincronizar();
  }

  document.querySelectorAll('.abas button').forEach(function (b) { b.onclick = function () { trocarAba(b.dataset.aba); }; });
  function trocarAba(a) {
    document.querySelectorAll('.abas button').forEach(function (b) { b.classList.toggle('on', b.dataset.aba === a); });
    $('abaVenda').classList.toggle('oculto', a !== 'venda');
    $('abaHoje').classList.toggle('oculto', a !== 'hoje');
    $('rodape').classList.toggle('oculto', a !== 'venda');
    if (a === 'hoje') carregarHoje();
  }

  function produtosAtivos() { return (cfg.produtos || []).filter(function (p) { return p.ativo !== false; }); }

  function novaVenda() {
    carrinho = {};
    var ps = produtosAtivos();
    ps.forEach(function (p) { carrinho[p.codigo] = ps.length === 1 ? 1 : 0; });
    pagamento = ''; parcelas = 1; dividir = false; pag2 = ''; $('inpValor1').value = '';
    $('inpRecebido').value = ''; $('inpCliente').value = ''; $('inpTel').value = '';
    $('detCliente').open = false;
    montarProdutos(); montarPagamentos(); calcular(); avisos();
  }

  function montarProdutos() {
    $('produtos').innerHTML = produtosAtivos().map(function (p) {
      return '<div class="card" data-prod="' + esc(p.codigo) + '">' +
        '<div class="produto"><img src="capa.jpg" alt=""><div><h1 class="titulo">' + esc(p.nome) + '</h1><div class="autor">' + esc(p.autor || '') + '</div></div></div>' +
        '<div class="faixas">' +
          '<div class="faixa" data-f="1"><small>1 livro</small><b class="mono">' + brl(p.preco1) + '</b></div>' +
          '<div class="faixa" data-f="2"><small>2 livros</small><b class="mono">' + brl(p.preco2) + '</b></div>' +
          '<div class="faixa" data-f="3"><small>3 ou mais</small><b class="mono">' + brl(p.preco3) + '</b></div>' +
        '</div>' +
        '<div class="qtd"><button class="menos" aria-label="Menos">−</button><div class="n mono">0</div><button class="mais" aria-label="Mais">+</button></div>' +
        '<div class="atalhos"><button data-q="1">1</button><button data-q="2">2</button><button data-q="3">3</button><button data-q="5">5</button><button data-q="10">10</button></div>' +
        '<p class="pequeno" style="text-align:center;margin:10px 0 0" data-sub></p>' +
      '</div>';
    }).join('') || '<div class="card vazio">Nenhum produto ativo na planilha.</div>';

    document.querySelectorAll('[data-prod]').forEach(function (el) {
      var cod = el.dataset.prod;
      el.querySelector('.menos').onclick = function () { carrinho[cod] = Math.max(0, (carrinho[cod] || 0) - 1); calcular(); };
      el.querySelector('.mais').onclick = function () { carrinho[cod] = Math.min(999, (carrinho[cod] || 0) + 1); calcular(); };
      el.querySelectorAll('[data-q]').forEach(function (b) { b.onclick = function () { carrinho[cod] = Number(b.dataset.q); calcular(); }; });
    });
  }

  function montarPagamentos() {
    $('pagamentos').innerHTML = (cfg.pagamentos || PAD.pagamentos).map(function (p) {
      return '<button class="pag" data-pag="' + esc(p) + '">' + icone(p) + '<span>' + esc(p) + '</span></button>';
    }).join('');
    document.querySelectorAll('[data-pag]').forEach(function (b) {
      b.onclick = function () {
        pagamento = b.dataset.pag; parcelas = 1; if (pag2 === pagamento) pag2 = '';
        calcular();
        if (dividir) setTimeout(function () { $('inpValor1').focus(); }, 50);
        else if (ehDinheiro()) setTimeout(function () { $('inpRecebido').focus(); }, 50);
      };
    });
  }
  $('btnDividir').onclick = function () {
    dividir = !dividir; pag2 = ''; $('inpValor1').value = ''; parcelas = 1; calcular();
    if (dividir) $('boxDividir').scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  $('inpValor1').addEventListener('input', function () { parcelas = 1; calcular(); });
  /** Valores do pagamento dividido: [valor da 1ª forma, valor da 2ª forma] */
  function valoresDivididos(total) {
    var v1 = Math.round(parseValor($('inpValor1').value) * 100) / 100;
    return [v1, Math.round((total - v1) * 100) / 100];
  }
  /** Texto final da forma de pagamento (simples ou dividido) */
  function pagamentoFinal(total) {
    if (!dividir) return pagamento;
    var v = valoresDivididos(total);
    return API.textoDividido(pagamento, v[0], pag2, v[1]);
  }
  /** Valor que vai no crédito (para a regra de parcelas) */
  function valorNoCredito(total) {
    if (!dividir) return total;
    var v = valoresDivididos(total);
    if (API.ehCredito(pagamento)) return v[0];
    if (API.ehCredito(pag2)) return v[1];
    return 0;
  }
  function montarDividir(total) {
    $('btnDividir').textContent = dividir ? 'Voltar para uma forma de pagamento' : 'Dividir em 2 formas de pagamento';
    $('boxDividir').classList.toggle('oculto', !dividir);
    if (!dividir) return;
    $('lblForma1').textContent = '1ª forma: ' + (pagamento || '—');
    var v = valoresDivididos(total);
    $('lblValor2').textContent = v[0] > 0 && v[1] > 0 ? brl(v[1]) : '—';
    $('pagamentos2').innerHTML = (cfg.pagamentos || PAD.pagamentos).filter(function (p) { return p !== pagamento; }).map(function (p) {
      return '<button class="pag' + (p === pag2 ? ' sel' : '') + '" type="button" data-pag2="' + esc(p) + '"><span>' + esc(p) + '</span></button>';
    }).join('');
    document.querySelectorAll('[data-pag2]').forEach(function (b) { b.onclick = function () { pag2 = b.dataset.pag2; parcelas = 1; calcular(); }; });
  }
  function ehDinheiro() { return pagamento.toLowerCase().indexOf('dinheiro') >= 0; }

  function itensVenda() {
    return produtosAtivos().filter(function (p) { return carrinho[p.codigo] > 0; }).map(function (p) {
      var q = carrinho[p.codigo], u = API.precoUnit(p, q);
      return { codigo: p.codigo, nome: p.nome, qtd: q, unit: u, total: Math.round(u * q * 100) / 100, cheio: Math.round(p.preco1 * q * 100) / 100 };
    });
  }

  function parseValor(s) { s = String(s || '').replace(/[^\d,.]/g, ''); if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.'); return Number(s) || 0; }

  function calcular() {
    var itens = itensVenda();
    var total = itens.reduce(function (a, i) { return a + i.total; }, 0);
    var cheio = itens.reduce(function (a, i) { return a + i.cheio; }, 0);
    total = Math.round(total * 100) / 100;

    produtosAtivos().forEach(function (p) {
      var el = document.querySelector('[data-prod="' + CSS.escape(p.codigo) + '"]'); if (!el) return;
      var q = carrinho[p.codigo] || 0;
      el.querySelector('.n').textContent = q;
      var faixa = q >= 3 ? 3 : q;
      el.querySelectorAll('.faixa').forEach(function (f) { f.classList.toggle('ativa', Number(f.dataset.f) === faixa); });
      el.querySelector('[data-sub]').textContent = q ? q + ' × ' + brl(API.precoUnit(p, q)) + ' = ' + brl(API.precoUnit(p, q) * q) : 'Escolha a quantidade';
    });
    $('lblTotal').textContent = brl(total);
    $('lblEco').textContent = cheio - total > 0.004 ? 'Promoção: economia de ' + brl(cheio - total) : '';

    document.querySelectorAll('[data-pag]').forEach(function (b) { b.classList.toggle('sel', b.dataset.pag === pagamento); });
    $('boxTroco').classList.toggle('oculto', !ehDinheiro() || dividir);
    if (ehDinheiro() && !dividir) {
      var notas = [], base = [20, 50, 100, 150, 200, 300];
      if (total > 0) notas.push(total);
      base.forEach(function (n) { if (n > total && notas.length < 5) notas.push(n); });
      $('notas').innerHTML = notas.map(function (n, i) { return '<button data-nota="' + n + '">' + (i === 0 ? 'Valor exato' : brl(n)) + '</button>'; }).join('');
      document.querySelectorAll('[data-nota]').forEach(function (b) { b.onclick = function () { $('inpRecebido').value = Number(b.dataset.nota).toFixed(2).replace('.', ','); troco(); }; });
      troco();
    }
    montarDividir(total);
    montarParcelas(valorNoCredito(total));
    $('btnFinalizar').disabled = !(total > 0);
    return total;
  }
  function faixasParcelas() { return API.lerFaixas(cfg.parcelamento || PAD.parcelamento); }
  function montarParcelas(total) {
    var credito = dividir ? (API.ehCredito(pagamento) || API.ehCredito(pag2)) && total > 0 : API.ehCredito(pagamento);
    $('boxParcelas').classList.toggle('oculto', !credito);
    if (!credito) { parcelas = 1; return; }
    var faixas = faixasParcelas(), max = API.maxParcelas(total, faixas), topo = faixas[faixas.length - 1][1];
    if (parcelas > max) parcelas = max;
    var html = '';
    for (var n = 1; n <= topo; n++) {
      var pode = n <= max;
      // mostra só as opções possíveis e a próxima (para o caixa saber o que destrava)
      if (!pode && n > max + 1) continue;
      var lbl = n === 1 ? 'À vista' : n + 'x';
      var sub = pode ? (n === 1 ? brl(total) : brl(total / n)) : 'a partir de ' + brl((faixas.filter(function (f) { return f[1] >= n; })[0] || [0])[0]);
      html += '<button type="button" data-parc="' + n + '"' + (pode ? '' : ' disabled') + (n === parcelas ? ' class="sel"' : '') + '>' + lbl + '<small>' + sub + '</small></button>';
    }
    $('parcelas').innerHTML = html;
    $('lblRegraParc').textContent = max > 1 ? 'até ' + max + 'x sem juros' : 'parcelamento a partir de ' + brl(faixas[0][0]);
    document.querySelectorAll('[data-parc]').forEach(function (b) { b.onclick = function () { parcelas = Number(b.dataset.parc); calcular(); }; });
  }
  function textoPagamento(pag, parc, total) {
    return esc(pag) + (API.ehCredito(pag) && parc > 1 ? ' · ' + parc + 'x de ' + brl(total / parc) : (API.ehCredito(pag) ? ' · à vista' : ''));
  }

  function troco() {
    var total = itensVenda().reduce(function (a, i) { return a + i.total; }, 0);
    var r = parseValor($('inpRecebido').value);
    var el = $('lblTroco');
    if (!r) { el.textContent = '—'; el.style.color = ''; return; }
    var t = r - total;
    el.textContent = t < -0.004 ? 'Faltam ' + brl(-t) : brl(t);
    el.style.color = t < -0.004 ? 'var(--vermelho)' : 'var(--verde)';
  }
  $('inpRecebido').addEventListener('input', troco);

  function avisos() {
    var semServ = !API.url();
    $('avisoServidor').classList.toggle('oculto', !semServ);
    $('avisoServidor').innerHTML = semServ ? '<span>⚙️</span><span>Servidor ainda não configurado: as vendas ficam guardadas neste aparelho e serão enviadas à planilha assim que ele for configurado.</span>' : '';
    var s = cfg.saldos && sessao ? cfg.saldos[sessao.filial] : undefined;
    var mostrar = typeof s === 'number' && s <= (cfg.alertaEstoque || 5);
    $('avisoEstoque').classList.toggle('oculto', !mostrar);
    if (mostrar) $('avisoEstoque').innerHTML = '<span>📦</span><span>' + (s <= 0 ? 'Pelo controle, esta filial está <b>sem livros</b>. Avise o administrador.' : 'Restam <b>' + s + '</b> livros nesta filial, pelo controle.') + '</span>';
  }

  /* ---------- Finalizar ---------- */
  $('btnFinalizar').onclick = function () {
    var itens = itensVenda();
    var total = calcular();
    if (!itens.length) return API.toast('Escolha a quantidade', 'erro');
    if (!pagamento) { API.toast('Escolha a forma de pagamento', 'erro'); $('pagamentos').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    if (dividir) {
      var vd = valoresDivididos(total);
      if (!pag2) return API.toast('Escolha a 2ª forma de pagamento', 'erro');
      if (!(vd[0] > 0) || !(vd[1] > 0)) return API.toast('O valor da 1ª forma precisa ser maior que zero e menor que ' + brl(total), 'erro');
    }
    var pagFinal = pagamentoFinal(total);
    var recebido = !dividir && ehDinheiro() ? parseValor($('inpRecebido').value) : 0;
    if (recebido && recebido + 0.004 < total) return API.toast('Valor recebido menor que o total', 'erro');

    var linhas = itens.map(function (i) { return '<dt>' + i.qtd + '× ' + esc(i.nome) + '<br><small>' + brl(i.unit) + ' cada</small></dt><dd class="mono">' + brl(i.total) + '</dd>'; }).join('');
    abrirModal('<div class="recibo"><span class="sobre">Confirme a venda</span><h2 class="titulo" style="margin-top:6px">' + brl(total) + '</h2>' +
      '<dl>' + linhas + '<dt>Pagamento</dt><dd>' + textoPagamento(pagFinal, parcelas, valorNoCredito(total)) + '</dd>' +
      (recebido ? '<dt>Recebido</dt><dd class="mono">' + brl(recebido) + '</dd><dt>Troco</dt><dd class="mono">' + brl(recebido - total) + '</dd>' : '') +
      ($('inpCliente').value.trim() ? '<dt>Cliente</dt><dd>' + esc($('inpCliente').value.trim()) + '</dd>' : '') +
      '</dl><div class="grid2"><button class="btn claro" data-fechar>Voltar</button><button class="btn vermelho" id="btnConfirmar">Confirmar</button></div></div>');

    $('btnConfirmar').onclick = function () {
      this.disabled = true;
      var agora = new Date();
      var venda = {
        id: 'V' + agora.getTime().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase(),
        quando: agora.toISOString(), filial: sessao.filial, vendedor: sessao.vendedor,
        itens: itens.map(function (i) { return { codigo: i.codigo, qtd: i.qtd }; }),
        pagamento: pagFinal, parcelas: API.ehCredito(pagFinal) ? parcelas : '', recebido: recebido || '', cliente: $('inpCliente').value.trim(), telefone: $('inpTel').value.trim(),
        dispositivo: dispositivo
      };
      var hist = ls.get('pdv_hist', []);
      hist.push({ id: venda.id, quando: venda.quando, data: API.hojeISO(agora), filial: venda.filial, vendedor: venda.vendedor,
        qtd: itens.reduce(function (a, i) { return a + i.qtd; }, 0), total: total, pagamento: pagFinal, parcelas: venda.parcelas, cliente: venda.cliente, status: 'OK', sinc: false });
      ls.set('pdv_hist', hist.slice(-500));
      var fila = ls.get('pdv_fila', []); fila.push({ tipo: 'venda', venda: venda, codigo: sessao.codigo }); ls.set('pdv_fila', fila);
      if (cfg.saldos && typeof cfg.saldos[sessao.filial] === 'number') { cfg.saldos[sessao.filial] -= hist[hist.length - 1].qtd; ls.set('pdv_config', cfg); }

      abrirModal('<div class="recibo"><div class="check"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3"><path d="M5 12l5 5 9-10"/></svg></div>' +
        '<h2 class="titulo">Venda registrada</h2><p class="pequeno mono">Nº ' + venda.id + '</p>' +
        '<dl><dt>Total</dt><dd class="mono">' + brl(total) + '</dd><dt>Pagamento</dt><dd>' + textoPagamento(pagFinal, venda.parcelas, valorNoCredito(total)) + '</dd>' +
        (recebido ? '<dt>Troco</dt><dd class="mono">' + brl(recebido - total) + '</dd>' : '') + '</dl>' +
        '<button class="btn vermelho bloco" id="btnNova">Nova venda</button></div>');
      $('btnNova').onclick = function () { fecharModal(); novaVenda(); window.scrollTo({ top: 0, behavior: 'smooth' }); };
      atualizarSinc();
      sincronizar();
    };
  };

  /* ---------- Sincronização ---------- */
  function atualizarSinc(erro) {
    var n = ls.get('pdv_fila', []).length, el = $('lblSinc');
    el.className = 'status-sinc';
    if (!API.url()) { el.classList.add('off'); el.textContent = n ? n + ' no aparelho' : 'Sem servidor'; return; }
    var b = document.getElementById('bannerInstalar');
    if (b && n && window.Instalar && !Instalar.instalado()) b.classList.remove('dispensado');
    if (n) { el.classList.add('pendente'); el.textContent = (sincronizando ? 'Enviando ' : n + ' pendente') + (sincronizando ? '…' : (n > 1 ? 's' : '')); }
    else if (erro) { el.classList.add('off'); el.textContent = 'Offline'; }
    else el.textContent = '✓ Planilha em dia';
  }
  $('lblSinc').onclick = function () { sincronizar(true); };

  var esperaSinc = 0, proximaSinc = 0;
  function codigoDo(item) {
    var fil = item.tipo === 'venda' ? item.venda.filial : item.filial;
    return item.codigo || codigosSalvos()[fil] || (sessao && sessao.filial === fil ? sessao.codigo : '');
  }
  async function sincronizar(manual) {
    if (sincronizando || !API.url()) { atualizarSinc(); return; }
    if (!manual && Date.now() < proximaSinc) { atualizarSinc(true); return; }
    sincronizando = true; atualizarSinc();
    var erroRede = false;
    try {
      while (true) {
        var fila = ls.get('pdv_fila', []);
        if (!fila.length) break;
        // Envia em pacotes de até 50 (uma única chamada ao servidor)
        var pacote = fila.slice(0, 50);
        var itens = pacote.map(function (it) {
          var fil = it.tipo === 'venda' ? it.venda.filial : it.filial;
          return it.tipo === 'venda' ? { tipo: 'venda', venda: it.venda, codigo: codigoDo(it) }
            : { tipo: 'cancelar', id: it.id, por: it.por, motivo: it.motivo, filial: fil, codigo: codigoDo(it) };
        });
        var resp;
        try { resp = await API.post({ action: 'lote', itens: itens }); }
        catch (e) {
          if (e.servidor) { API.toast('Planilha recusou: ' + msgErro(e), 'erro'); }
          else {
            erroRede = true;
            // espera crescente entre tentativas (5s, 10s, 20s... até 2 min) com um sorteio para os caixas não baterem juntos
            esperaSinc = Math.min(esperaSinc ? esperaSinc * 2 : 5000, 120000);
            proximaSinc = Date.now() + esperaSinc * (0.7 + Math.random() * 0.6);
            setTimeout(function () { sincronizar(); }, proximaSinc - Date.now() + 50);
          }
          break;
        }
        esperaSinc = 0; proximaSinc = 0;
        var enviados = {}, parar = false, erroCodigo = null;
        resp.resultados.forEach(function (r, k) {
          var it = pacote[k];
          if (r && r.ok) { enviados[k] = 1; marcarSinc(it); return; }
          var msg = String((r && r.erro) || '');
          if (it.tipo === 'cancelar' && /não encontrada/i.test(msg)) { enviados[k] = 1; return; }
          if (/^CODIGO:/.test(msg)) { erroCodigo = erroCodigo || { fil: it.tipo === 'venda' ? it.venda.filial : it.filial, msg: msg.replace(/^CODIGO:\s*/, '') }; }
          else API.toast('Planilha recusou uma venda: ' + msg, 'erro');
          parar = true;
        });
        // Remove da fila só o que foi aceito (a fila pode ter crescido durante o envio)
        var ids = pacote.filter(function (_, k) { return enviados[k]; });
        var atual = ls.get('pdv_fila', []).filter(function (it) { return ids.indexOf(it) < 0 && !ids.some(function (x) { return JSON.stringify(x) === JSON.stringify(it); }); });
        ls.set('pdv_fila', atual);
        if (erroCodigo) { sincronizando = false; pedirNovoCodigo(erroCodigo.fil, erroCodigo.msg); return; }
        if (parar) break;
      }
      if (manual && !ls.get('pdv_fila', []).length) API.toast('Tudo enviado para a planilha', 'ok');
    } finally {
      sincronizando = false; atualizarSinc(erroRede);
    }
  }
  function marcarSinc(item) {
    if (item.tipo !== 'venda') return;
    var h = ls.get('pdv_hist', []);
    h.forEach(function (x) { if (x.id === item.venda.id) x.sinc = true; });
    ls.set('pdv_hist', h);
  }
  window.addEventListener('online', function () { esperaSinc = 0; proximaSinc = 0; sincronizar(); });
  setInterval(function () { if (ls.get('pdv_fila', []).length) sincronizar(); }, 30000);

  async function carregarConfig(avisar) {
    try {
      var r = await API.get('config');
      cfg = { filiais: r.filiais && r.filiais.length ? r.filiais : PAD.filiais, produtos: r.produtos && r.produtos.length ? r.produtos : PAD.produtos,
        pagamentos: r.pagamentos && r.pagamentos.length ? r.pagamentos : PAD.pagamentos, alertaEstoque: r.alertaEstoque, parcelamento: r.parcelamento || '', saldos: r.saldos || {} };
      ls.set('pdv_config', cfg);
      if (avisar) API.toast('Conectado à planilha', 'ok');
      if (sessao && !$('telaApp').classList.contains('oculto')) {
        var vazio = !Object.keys(carrinho).some(function (k) { return carrinho[k] > (produtosAtivos().length === 1 ? 1 : 0); }) && !pagamento;
        if (vazio) novaVenda(); else avisos();
      } else montarFiliais();
      sincronizar();
    } catch (e) {
      if (avisar && e.message !== 'SEM_SERVIDOR') API.toast('Não conectou: ' + e.message, 'erro');
      if (sessao) avisos();
    }
  }

  /* ---------- Vendas de hoje ---------- */
  async function carregarHoje() {
    var hoje = API.hojeISO();
    var locais = ls.get('pdv_hist', []).filter(function (h) { return h.filial === sessao.filial && h.data === hoje; });
    renderHoje(resumoLocal(locais), 'neste aparelho');
    if (!API.url()) return;
    try {
      var r = await API.post({ action: 'resumoFilial', filial: sessao.filial, data: hoje, codigo: sessao.codigo });
      // junta o que ainda não subiu
      var idsServ = {}; r.lista.forEach(function (v) { idsServ[v.id] = 1; });
      var pend = locais.filter(function (h) { return !idsServ[h.id]; });
      pend.forEach(function (h) { r.lista.unshift({ id: h.id, hora: horaDe(h.quando), vendedor: h.vendedor, qtd: h.qtd, total: h.total, pagamento: h.pagamento, parcelas: h.parcelas, cliente: h.cliente, status: h.status, pend: true });
        if (h.status !== 'CANCELADA') { r.livros += h.qtd; r.total += h.total; r.porPagamento[h.pagamento] = (r.porPagamento[h.pagamento] || 0) + h.total; r.vendas++; } });
      cfg.saldos = cfg.saldos || {}; cfg.saldos[sessao.filial] = r.saldo - pend.filter(function (h) { return h.status !== 'CANCELADA'; }).reduce(function (a, h) { return a + h.qtd; }, 0);
      ls.set('pdv_config', cfg);
      r.saldo = cfg.saldos[sessao.filial];
      renderHoje(r, 'todos os caixas');
    } catch (e) { if (ehErroCodigo(e)) pedirNovoCodigo(sessao.filial, msgErro(e)); }
  }
  function horaDe(iso) { var d = new Date(iso); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }
  function resumoLocal(lista) {
    var r = { livros: 0, total: 0, vendas: 0, porPagamento: {}, lista: [], saldo: cfg.saldos ? cfg.saldos[sessao.filial] : undefined };
    lista.slice().reverse().forEach(function (h) {
      r.lista.push({ id: h.id, hora: horaDe(h.quando), vendedor: h.vendedor, qtd: h.qtd, total: h.total, pagamento: h.pagamento, parcelas: h.parcelas, cliente: h.cliente, status: h.status, pend: !h.sinc });
      if (h.status === 'CANCELADA') return;
      r.livros += h.qtd; r.total += h.total; r.vendas++;
      r.porPagamento[h.pagamento] = (r.porPagamento[h.pagamento] || 0) + h.total;
    });
    return r;
  }
  function renderHoje(r, fonte) {
    var minhas = {}, meusLivros = 0;
    r.lista.forEach(function (v) {
      if (v.status === 'CANCELADA' || v.vendedor !== sessao.vendedor) return;
      minhas[v.id] = 1; meusLivros += v.qtd;
    });
    var nMinhas = Object.keys(minhas).length;
    $('kMinhas').textContent = nMinhas;
    $('kMinhasSub').textContent = sessao.vendedor + ' · ' + meusLivros + (meusLivros === 1 ? ' livro' : ' livros');
    $('kLivros').textContent = r.livros;
    $('kVendas').textContent = r.vendas + (r.vendas === 1 ? ' venda' : ' vendas') + ' · ' + fonte;
    $('kSaldo').textContent = typeof r.saldo === 'number' ? r.saldo : '—';
    r.porPagamento = API.somarPorForma(r.porPagamento);
    var pags = Object.keys(r.porPagamento);
    $('listaPag').innerHTML = pags.length ? pags.map(function (p) { return '<li><div class="info"><b>' + esc(p) + '</b></div><div class="valor mono">' + API.sigilo(brl(r.porPagamento[p])) + '</div></li>'; }).join('') : '<li class="vazio">Nenhuma venda hoje ainda.</li>';
    $('listaVendas').innerHTML = r.lista.length ? r.lista.map(function (v) {
      var canc = v.status === 'CANCELADA';
      return '<li><div class="info' + (canc ? ' riscado' : '') + '"><b>' + v.qtd + (v.qtd === 1 ? ' livro' : ' livros') + ' · ' + esc(v.pagamento) + (v.parcelas > 1 ? ' ' + v.parcelas + 'x' : '') + '</b>' +
        '<span>' + esc(v.hora) + ' · ' + esc(v.vendedor) + (v.cliente ? ' · ' + esc(v.cliente) : '') + '</span></div>' +
        (canc ? '<span class="tag canc">Cancelada</span>' : (v.pend ? '<span class="tag pend">Pendente</span>' : '')) +
        '<div class="valor mono' + (canc ? ' riscado' : '') + '">' + brl(v.total) + '</div>' +
        (canc ? '' : '<button class="btn claro peq" data-cancelar="' + esc(v.id) + '" aria-label="Cancelar venda">✕</button>') + '</li>';
    }).join('') : '<li class="vazio">Nenhuma venda hoje ainda.</li>';
    document.querySelectorAll('[data-cancelar]').forEach(function (b) { b.onclick = function () { pedirCancelamento(b.dataset.cancelar); }; });
  }
  $('btnAtualizar').onclick = function () { carregarHoje(); sincronizar(); };

  function pedirCancelamento(id) {
    abrirModal('<h2 class="titulo" style="font-size:30px;margin-bottom:10px">Cancelar venda?</h2>' +
      '<p class="pequeno">A venda continua na planilha, marcada como cancelada, e sai dos totais.</p>' +
      '<label class="campo"><span>Motivo</span><input id="inpMotivo" class="input" placeholder="Ex.: lançada em dobro" maxlength="120"></label>' +
      '<div class="grid2"><button class="btn claro" data-fechar>Voltar</button><button class="btn vermelho" id="btnCancOk">Cancelar venda</button></div>');
    $('btnCancOk').onclick = function () {
      var motivo = $('inpMotivo').value.trim();
      if (!motivo) return API.toast('Informe o motivo', 'erro');
      var h = ls.get('pdv_hist', []); var achou = false;
      h.forEach(function (x) { if (x.id === id) { x.status = 'CANCELADA'; achou = true; } });
      ls.set('pdv_hist', h);
      var fila = ls.get('pdv_fila', []);
      fila.push({ tipo: 'cancelar', id: id, por: sessao.vendedor, motivo: motivo, filial: sessao.filial, codigo: sessao.codigo });
      ls.set('pdv_fila', fila);
      fecharModal(); API.toast('Venda cancelada', 'ok');
      sincronizar().then(carregarHoje); carregarHoje();
    };
  }

  /* ---------- Código da filial trocado ---------- */
  function pedirNovoCodigo(filial, motivo) {
    if (!$('modal').classList.contains('oculto')) {
      if ($('novoCod')) return;
      clearTimeout(pedirNovoCodigo._t);
      pedirNovoCodigo._t = setTimeout(function () { pedirNovoCodigo(filial, motivo); }, 1500);
      return;
    }
    abrirModal('<span class="sobre">' + esc(filial) + '</span><h2 class="titulo" style="font-size:30px;margin:6px 0 10px">Código da filial</h2>' +
      '<p class="pequeno">' + esc(motivo) + '. Peça o código atual ao administrador. As vendas deste aparelho continuam guardadas e serão enviadas assim que o código for confirmado.</p>' +
      '<label class="campo"><span>Código</span><input id="novoCod" class="input mono" inputmode="numeric" autocomplete="off" maxlength="12"></label>' +
      '<div class="grid2"><button class="btn claro" data-fechar>Depois</button><button class="btn vermelho" id="novoCodOk">Confirmar</button></div>');
    setTimeout(function () { $('novoCod').focus(); }, 80);
    $('novoCodOk').onclick = async function () {
      var cod = $('novoCod').value.replace(/\s/g, ''); if (!cod) return;
      this.disabled = true;
      try { await API.post({ action: 'loginFilial', filial: filial, codigo: cod }); }
      catch (e) { this.disabled = false; return API.toast(msgErro(e), 'erro'); }
      var cs = codigosSalvos(); cs[filial] = cod; ls.set('pdv_codigos', cs);
      var fila = ls.get('pdv_fila', []);
      fila.forEach(function (it) { var f = it.tipo === 'venda' ? it.venda.filial : it.filial; if (f === filial) it.codigo = cod; });
      ls.set('pdv_fila', fila);
      if (sessao && sessao.filial === filial) { sessao.codigo = cod; ls.set('pdv_sessao', sessao); }
      fecharModal(); API.toast('Código confirmado', 'ok'); sincronizar();
    };
  }

  /* ---------- Modal ---------- */
  function abrirModal(html) { $('modalConteudo').innerHTML = html; $('modal').classList.remove('oculto');
    $('modalConteudo').querySelectorAll('[data-fechar]').forEach(function (b) { b.onclick = fecharModal; }); }
  function fecharModal() { $('modal').classList.add('oculto'); }
  $('modal').addEventListener('click', function (e) { if (e.target === $('modal') && !$('btnNova')) fecharModal(); });

  /* ---------- Avisos de vendas não enviadas e instalação ---------- */
  window.addEventListener('beforeunload', function (e) {
    if (ls.get('pdv_fila', []).length) { e.preventDefault(); e.returnValue = ''; return ''; }
  });
  (function () {
    var b = $('bannerInstalar');
    var ate = ls.get('pdv_inst_dispensa', 0);
    if (ate && Date.now() < ate) b.classList.add('dispensado');
    b.querySelector('[data-fechar-instalar]').onclick = function (e) {
      e.stopPropagation(); b.classList.add('dispensado'); ls.set('pdv_inst_dispensa', Date.now() + 3 * 86400000);
    };
  })();

  /* ---------- Início ---------- */
  if (sessao && sessao.filial && sessao.codigo) abrirApp(); else mostrarEntrada();
  carregarConfig(false);
})();
