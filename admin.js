/* Admin — Fechado Para Balanço */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var brl = API.brl, esc = API.esc;
  var PAD = window.PDV_CONFIG.padrao;
  var sess = JSON.parse(localStorage.getItem('adm_sessao') || 'null');
  var dados = null;
  var periodo = 'tudo';
  var NOMES_TIPO = { ENTRADA: 'Entrada no estoque', ENVIO: 'Envio para filial', DEVOLUCAO: 'Devolução da filial', AJUSTE_FILIAL: 'Ajuste na filial', AJUSTE_CENTRAL: 'Ajuste no estoque central' };

  if (window.PDV_CONFIG.PLANILHA_URL) $('lnkPlanilha').href = window.PDV_CONFIG.PLANILHA_URL; else $('lnkPlanilha').classList.add('oculto');

  /* ---------- Login ---------- */
  function telaLogin() { $('telaLogin').classList.remove('oculto'); $('telaAdmin').classList.add('oculto'); $('inpNome').value = localStorage.getItem('adm_nome') || ''; }
  function telaAdmin() { $('telaLogin').classList.add('oculto'); $('telaAdmin').classList.remove('oculto'); $('lblQuem').textContent = sess.nome; carregar(); }

  $('btnLogin').onclick = async function () {
    var nome = $('inpNome').value.trim(), pin = $('inpPin').value.trim();
    if (nome.length < 2) return API.toast('Digite seu nome', 'erro');
    if (!pin) return API.toast('Digite a senha', 'erro');
    if (!API.url()) return API.toast('Configure o servidor primeiro', 'erro');
    this.disabled = true;
    try {
      await API.post({ action: 'adminLogin', pin: pin });
      sess = { nome: nome, pin: pin };
      localStorage.setItem('adm_sessao', JSON.stringify(sess)); localStorage.setItem('adm_nome', nome);
      $('inpPin').value = '';
      telaAdmin();
    } catch (e) { API.toast(e.message === 'SEM_SERVIDOR' ? 'Configure o servidor' : e.message, 'erro'); }
    this.disabled = false;
  };
  $('inpPin').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('btnLogin').click(); });
  $('btnSair').onclick = function () { sess = null; localStorage.removeItem('adm_sessao'); telaLogin(); };

  $('btnServidor').onclick = function () {
    abrirModal('<h2 class="titulo" style="font-size:30px;margin-bottom:14px">Servidor</h2>' +
      '<label class="campo"><span>Endereço do App da Web (/exec)</span><input id="cfgUrl" class="input" value="' + esc(API.url()) + '"></label>' +
      '<label class="campo"><span>Chave do app</span><input id="cfgChave" class="input" value="' + esc(API.chave()) + '"></label>' +
      '<div class="grid2"><button class="btn claro" data-fechar>Cancelar</button><button class="btn vermelho" id="cfgSalvar">Salvar</button></div>');
    $('cfgSalvar').onclick = function () { API.configurar($('cfgUrl').value, $('cfgChave').value); fecharModal(); API.toast('Salvo', 'ok'); };
  };

  /* ---------- Período ---------- */
  function intervalo() {
    var hoje = new Date(), iso = API.hojeISO;
    if (periodo === 'hoje') return [iso(hoje), iso(hoje)];
    if (periodo === '7') { var d = new Date(); d.setDate(d.getDate() - 6); return [iso(d), iso(hoje)]; }
    if (periodo === 'mes') return [iso(new Date(hoje.getFullYear(), hoje.getMonth(), 1)), iso(hoje)];
    if (periodo === 'custom') return [$('dDe').value, $('dAte').value];
    return ['', ''];
  }
  document.querySelectorAll('#periodo button').forEach(function (b) {
    b.onclick = function () { periodo = b.dataset.p; marcarPeriodo(); var r = intervalo(); $('dDe').value = r[0]; $('dAte').value = r[1]; carregar(); };
  });
  ['dDe', 'dAte'].forEach(function (id) { $(id).onchange = function () { periodo = 'custom'; marcarPeriodo(); carregar(); }; });
  function marcarPeriodo() { document.querySelectorAll('#periodo button').forEach(function (b) { b.classList.toggle('on', b.dataset.p === periodo); }); }

  /* ---------- Dados ---------- */
  // Atualização: uma de cada vez; se pedirem outra no meio, roda de novo no fim (sempre fica com o dado mais novo)
  var carregando = false, pendente = false, ultimaAtualizacao = 0;
  function marcarAtualizacao(estado) {
    var el = $('lblAtualizado'); if (!el) return;
    if (estado === 'carregando') { el.textContent = 'Atualizando…'; el.classList.add('girando'); return; }
    el.classList.remove('girando');
    if (estado === 'erro') { el.textContent = 'Sem conexão · tocar para tentar'; return; }
    var d = new Date(ultimaAtualizacao);
    el.textContent = 'Atualizado às ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ':' + String(d.getSeconds()).padStart(2, '0');
  }
  async function carregar() {
    if (!sess) return;
    if (carregando) { pendente = true; return; }
    carregando = true; marcarAtualizacao('carregando');
    var r = intervalo();
    try {
      dados = await API.post({ action: 'adminPainel', pin: sess.pin, de: r[0], ate: r[1] });
      $('avisoErro').classList.add('oculto');
      ultimaAtualizacao = Date.now();
      render();
      marcarAtualizacao('ok');
    } catch (e) {
      marcarAtualizacao('erro');
      if (/senha/i.test(e.message)) { API.toast(e.message, 'erro'); carregando = false; $('btnSair').click(); return; }
      $('avisoErro').classList.remove('oculto');
      $('avisoErro').textContent = e.message === 'SEM_SERVIDOR' ? 'Servidor não configurado.' : 'Não foi possível carregar: ' + e.message;
    } finally {
      carregando = false;
      if (pendente) { pendente = false; carregar(); }
    }
  }

  function render() {
    var d = dados, t = d.totais;
    var fu = d.funcionarios || { total: 0, livros: 0, vendas: 0, lista: [], porPagamento: {} };
    // Pagamentos divididos ("Dinheiro R$ 50,00 + Cartão de crédito R$ 19,90") entram em cada forma pelo seu valor
    t.porPagamento = API.somarPorForma(t.porPagamento); fu.porPagamento = API.somarPorForma(fu.porPagamento || {});
    d.filiais.forEach(function (f) { f.porPagamento = API.somarPorForma(f.porPagamento); });
    // Barra (matriz) separada das filiais
    var bar = d.filiais.filter(function (f) { return API.ehBarra(f.filial); })[0] || { total: 0, livros: 0, saldo: 0, vendas: 0, porPagamento: {}, enviados: 0, devolvidos: 0, ajustes: 0, vendidosTotal: 0 };
    var outras = d.filiais.filter(function (f) { return !API.ehBarra(f.filial); });
    var fil = { total: 0, livros: 0, saldo: 0, env: 0, vend: 0, porPagamento: {} };
    outras.forEach(function (f) {
      fil.total += f.total; fil.livros += f.livros; fil.saldo += f.saldo; fil.env += f.enviados - f.devolvidos + f.ajustes; fil.vend += f.vendidosTotal;
      Object.keys(f.porPagamento).forEach(function (k) { fil.porPagamento[k] = Math.round(((fil.porPagamento[k] || 0) + f.porPagamento[k]) * 100) / 100; });
    });
    fil.total = Math.round(fil.total * 100) / 100;
    // Totais gerais = Barra + filiais + funcionários
    var geral = { total: Math.round((t.total + fu.total) * 100) / 100, livros: t.livros + fu.livros, vendas: t.vendas + fu.vendas, porPagamento: {} };
    [t.porPagamento, fu.porPagamento || {}].forEach(function (pp) { Object.keys(pp).forEach(function (k) { geral.porPagamento[k] = Math.round(((geral.porPagamento[k] || 0) + pp[k]) * 100) / 100; }); });
    $('kTotal').innerHTML = API.sigilo(brl(geral.total));
    $('kVendas').innerHTML = '<span class="linha-kpi">Barra ' + API.sigilo(brl(bar.total)) + '</span><span class="linha-kpi">Filiais ' + API.sigilo(brl(fil.total)) + '</span>' + (fu.vendas ? '<span class="linha-kpi">Funcionários ' + API.sigilo(brl(fu.total)) + '</span>' : '');
    $('kLivros').textContent = geral.livros;
    $('kTicket').innerHTML = '<span class="linha-kpi">' + bar.livros + ' na Barra</span><span class="linha-kpi">' + fil.livros + ' nas filiais</span>' + (fu.livros ? '<span class="linha-kpi">' + fu.livros + ' funcionários</span>' : '');
    $('kCentral').textContent = d.central.saldo;
    $('kCentral').className = 'mono' + (d.central.saldo < 0 ? ' vermelho' : '');
    $('kCentralSub').innerHTML = '<span class="linha-kpi">' + d.central.entradas + ' entraram</span><span class="linha-kpi">' + (d.central.enviados - d.central.devolvidos) + ' enviados</span>';
    $('kBarra').textContent = bar.saldo;
    $('kFiliais').textContent = fil.saldo;

    var pags = (d.config.pagamentos || PAD.pagamentos).slice();
    Object.keys(geral.porPagamento).forEach(function (p) { if (pags.indexOf(p) < 0) pags.push(p); });
    var alerta = d.config.alertaEstoque || 5;

    var cab = '<thead><tr><th>Local</th><th class="num">Enviados</th><th class="num">Vendidos</th><th class="num">Saldo</th>' +
      '<th class="num">Livros no período</th><th class="num">Faturamento</th>' + pags.map(function (p) { return '<th class="num">' + esc(p) + '</th>'; }).join('') +
      '<th>Última venda</th><th></th></tr></thead>';
    var max = Math.max.apply(null, d.filiais.map(function (f) { return f.total; }).concat([1]));
    var tot = { env: 0, vend: 0, saldo: 0, livros: 0, total: 0 };
    function secao(txt) { return '<tr class="secao"><td colspan="' + (8 + pags.length) + '">' + txt + '</td></tr>'; }
    var linhas = [bar].concat(outras).filter(function (f) { return f.filial; }).map(function (f, i) {
      tot.env += f.enviados - f.devolvidos + f.ajustes; tot.vend += f.vendidosTotal; tot.saldo += f.saldo; tot.livros += f.livros; tot.total += f.total;
      var baixo = (f.enviados > 0 || f.vendidosTotal > 0) && f.saldo <= alerta;
      var ehB = API.ehBarra(f.filial);
      return (ehB ? secao('Matriz') : (i === 1 || (i === 0 && !bar.filial) ? secao('Filiais') : '')) +
        '<tr class="clicavel' + (ehB ? ' linha-barra' : '') + '" data-filial="' + esc(f.filial) + '"><td><b>' + esc(API.nomeFilial(f.filial)) + '</b>' + (f.ativa ? '' : ' <span class="tag">inativa</span>') + '</td>' +
        '<td class="num">' + (f.enviados - f.devolvidos + f.ajustes) + '</td><td class="num">' + f.vendidosTotal + '</td>' +
        '<td class="num ' + (baixo ? 'saldo-baixo' : '') + '">' + f.saldo + '</td>' +
        '<td class="num">' + f.livros + '</td><td class="num"><div style="display:flex;align-items:center;gap:8px;justify-content:flex-end"><div class="barra"><i style="width:' + Math.round(f.total / max * 100) + '%"></i></div>' + API.sigilo(brl(f.total)) + '</div></td>' +
        pags.map(function (p) { return '<td class="num">' + (f.porPagamento[p] ? API.sigilo(brl(f.porPagamento[p])) : '—') + '</td>'; }).join('') +
        '<td>' + (f.ultimaVenda ? f.ultimaVenda.split('-').reverse().join('/') : '—') + '</td>' +
        '<td><button class="btn claro peq" data-enviar="' + esc(f.filial) + '">Enviar</button></td></tr>';
    }).join('');
    var linhaFil = '<tr class="subtotal"><td>Total filiais</td><td class="num">' + fil.env + '</td><td class="num">' + fil.vend + '</td><td class="num">' + fil.saldo + '</td><td class="num">' + fil.livros + '</td><td class="num">' + API.sigilo(brl(fil.total)) + '</td>' +
      pags.map(function (p) { return '<td class="num">' + (fil.porPagamento[p] ? API.sigilo(brl(fil.porPagamento[p])) : '—') + '</td>'; }).join('') + '<td></td><td></td></tr>';
    var linhaFunc = fu.vendas ? '<tr style="background:#fff5f5"><td><b>Funcionários</b> <span class="pequeno">(estoque da Barra)</span></td><td class="num">—</td><td class="num">—</td><td class="num">—</td>' +
      '<td class="num">' + fu.livros + '</td><td class="num">' + API.sigilo(brl(fu.total)) + '</td>' +
      pags.map(function (p) { return '<td class="num">' + ((fu.porPagamento || {})[p] ? API.sigilo(brl(fu.porPagamento[p])) : '—') + '</td>'; }).join('') + '<td></td><td></td></tr>' : '';
    var rodape = linhaFil + linhaFunc + '<tr class="total"><td>Total geral</td><td class="num">' + tot.env + '</td><td class="num">' + tot.vend + '</td><td class="num">' + tot.saldo + '</td><td class="num">' + geral.livros + '</td><td class="num">' + API.sigilo(brl(geral.total)) + '</td>' +
      pags.map(function (p) { return '<td class="num">' + API.sigilo(brl(geral.porPagamento[p] || 0)) + '</td>'; }).join('') + '<td></td><td></td></tr>';
    $('tabFiliais').innerHTML = cab + '<tbody>' + linhas + rodape + '</tbody>';
    document.querySelectorAll('[data-enviar]').forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); formMov('ENVIO', b.dataset.enviar); }; });
    document.querySelectorAll('tr[data-filial]').forEach(function (tr) { tr.onclick = function () { $('fFilial').value = tr.dataset.filial; renderVendas(); $('listaVendas').scrollIntoView({ behavior: 'smooth', block: 'start' }); }; });

    $('listaPag').innerHTML = pags.map(function (p) {
      var v = geral.porPagamento[p] || 0, pct = geral.total ? Math.round(v / geral.total * 100) : 0;
      return '<li><div class="info"><b>' + esc(p) + '</b><div class="barra" style="margin-top:6px"><i style="width:' + pct + '%"></i></div></div><span class="pequeno">' + pct + '%</span><div class="valor mono">' + API.sigilo(brl(v)) + '</div></li>';
    }).join('');

    var sel = $('fFilial'), atual = sel.value;
    sel.innerHTML = '<option value="">Barra e filiais</option>' + [bar].concat(outras).filter(function (f) { return f.filial; }).map(function (f) { return '<option value="' + esc(f.filial) + '">' + esc(API.nomeFilial(f.filial)) + '</option>'; }).join('');
    sel.value = atual;
    renderVendas();

    renderCodigos();
    renderFuncionarios();

    $('listaMov').innerHTML = d.movimentos.length ? d.movimentos.map(function (m) {
      var sinal = (m.tipo === 'ENTRADA' || m.tipo === 'ENVIO') ? '+' : (m.tipo === 'DEVOLUCAO' ? '−' : (m.qtd > 0 ? '+' : ''));
      return '<li><div class="info"><b>' + esc(NOMES_TIPO[m.tipo] || m.tipo) + ' · ' + esc(API.nomeFilial(m.filial)) + '</b><span>' + esc(m.dataHora) + ' · ' + esc(m.responsavel) + (m.obs ? ' · ' + esc(m.obs) : '') + '</span></div>' +
        '<div class="valor mono">' + sinal + Math.abs(m.qtd) + '</div><button class="btn claro peq" data-delmov="' + esc(m.id) + '" aria-label="Excluir">✕</button></li>';
    }).join('') : '<li class="vazio">Nenhum movimento ainda. Comece com “Entrada no estoque”.</li>';
    document.querySelectorAll('[data-delmov]').forEach(function (b) { b.onclick = function () { excluirMov(b.dataset.delmov); }; });
  }

  function linkPDV() { return location.href.replace(/admin\.html.*$/, ''); }
  function msgCodigo(f) { return 'PDV do livro Fechado Para Balanço\nFilial: ' + API.nomeFilial(f.filial) + '\nCódigo de acesso: ' + f.codigo + '\nApp: ' + linkPDV(); }
  function igreja(n) { return (dados.igrejas || []).filter(function (x) { return x.filial === n; })[0]; }

  function renderCodigos() {
    var busca = ($('buscaIgreja').value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    var lista = (dados.igrejas || []).slice().sort(function (a, b) { return (API.ehBarra(b.filial) - API.ehBarra(a.filial)) || (b.ativa - a.ativa) || a.filial.localeCompare(b.filial); })
      .filter(function (f) { return !busca || f.filial.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').indexOf(busca) >= 0; });
    $('listaCodigos').innerHTML = lista.length ? lista.map(function (f) {
      return '<li class="igreja' + (f.ativa ? '' : ' inativa') + '" data-gerenciar="' + esc(f.filial) + '" role="button" tabindex="0">' +
        '<div class="nome"><b>' + esc(API.nomeFilial(f.filial)) + '</b>' + (API.ehBarra(f.filial) ? '<span class="tag">matriz</span>' : '') + (f.ativa ? '' : '<span class="tag">desativada</span>') + '</div>' +
        '<div class="cod mono">' + (f.codigo ? esc(f.codigo) : '<span class="tag canc">sem código</span>') + '</div>' +
        '<svg class="seta" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 6l6 6-6 6"/></svg></li>';
    }).join('') : '<li class="vazio">Nenhuma filial encontrada.</li>';
    document.querySelectorAll('[data-gerenciar]').forEach(function (b) { b.onclick = function () { gerenciarIgreja(b.dataset.gerenciar); }; });
  }
  $('buscaIgreja').oninput = function () { if (dados) renderCodigos(); };

  async function acaoAdmin(body, okMsg) {
    var r = await API.post(Object.assign({ pin: sess.pin }, body));
    API.toast(okMsg(r), 'ok');
    await carregar();
    return r;
  }

  function gerenciarIgreja(nome) {
    var f = igreja(nome);
    abrirModal('<span class="sobre">' + (API.ehBarra(f.filial) ? 'Matriz' : 'Filial') + '</span><h2 class="titulo" style="font-size:32px;margin:6px 0 14px">' + esc(API.nomeFilial(f.filial)) + '</h2>' +
      (f.ativa && f.codigo ? '<div class="grid2" style="margin-bottom:18px"><button class="btn" id="gZap">Enviar pelo WhatsApp</button><button class="btn claro" id="gCopiar">Copiar mensagem</button></div>' : '') +
      '<label class="campo"><span>Código de acesso (4 números)</span>' +
      '<div class="linha-flex"><input id="gCod" class="input mono" inputmode="numeric" maxlength="4" value="' + esc(f.codigo) + '" style="flex:1;font-size:22px;letter-spacing:.3em">' +
      '<button class="btn claro" id="gSortear" type="button">Gerar outro</button></div></label>' +
      '<p class="pequeno" style="margin-top:-6px">Ao salvar, o código antigo para de funcionar e os caixas dessa filial vão precisar do novo.</p>' +
      '<div class="grid2" style="margin-bottom:18px"><button class="btn claro" data-fechar>Fechar</button><button class="btn vermelho" id="gSalvar">Salvar código</button></div>' +
      '<div class="aviso ' + (f.ativa ? 'cinza' : 'amarelo') + '" style="align-items:center"><span style="flex:1">' +
        (f.ativa ? 'Filial <b>ativa</b>: aparece na lista do PDV.' : 'Filial <b>desativada</b>: não aparece no PDV e não consegue lançar vendas.') + '</span>' +
        '<button class="btn ' + (f.ativa ? 'contorno' : 'vermelho') + ' peq" id="gAtivar">' + (f.ativa ? 'Desativar' : 'Reativar') + '</button></div>');
    if ($('gZap')) {
      $('gZap').onclick = function () { window.open('https://wa.me/?text=' + encodeURIComponent(msgCodigo(f)), '_blank'); };
      $('gCopiar').onclick = function () {
        var t = msgCodigo(f);
        (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { API.toast('Mensagem copiada', 'ok'); }, function () { prompt('Copie:', t); });
      };
    }
    $('gSortear').onclick = async function () {
      if (!confirm('Gerar um código novo aleatório para ' + f.filial + '?')) return;
      this.disabled = true;
      try { await acaoAdmin({ action: 'adminNovoCodigo', filial: f.filial }, function (r) { return 'Novo código de ' + API.nomeFilial(f.filial) + ': ' + r.codigo; }); gerenciarIgreja(f.filial); }
      catch (e) { API.toast(e.message, 'erro'); this.disabled = false; }
    };
    $('gSalvar').onclick = async function () {
      var c = $('gCod').value.trim();
      if (!/^\d{4}$/.test(c)) return API.toast('O código precisa ter 4 números', 'erro');
      if (c === f.codigo) return fecharModal();
      this.disabled = true;
      try { await acaoAdmin({ action: 'adminDefinirCodigo', filial: f.filial, codigo: c }, function () { return 'Código de ' + f.filial + ' salvo'; }); fecharModal(); }
      catch (e) { API.toast(e.message, 'erro'); this.disabled = false; }
    };
    $('gAtivar').onclick = async function () {
      var ativar = !f.ativa;
      if (!ativar && !confirm('Desativar ' + f.filial + '? Ela some da lista do PDV e não consegue lançar vendas. O histórico continua na planilha.')) return;
      this.disabled = true;
      try { await acaoAdmin({ action: 'adminAtivarFilial', filial: f.filial, ativa: ativar }, function () { return f.filial + (ativar ? ' reativada' : ' desativada'); }); fecharModal(); }
      catch (e) { API.toast(e.message, 'erro'); this.disabled = false; }
    };
  }

  $('btnNovaIgreja').onclick = function () {
    abrirModal('<span class="sobre">Filiais</span><h2 class="titulo" style="font-size:32px;margin:6px 0 14px">Nova filial</h2>' +
      '<label class="campo"><span>Nome da filial</span><input id="nNome" class="input" maxlength="60" placeholder="Ex.: Recreio"></label>' +
      '<p class="pequeno" style="margin-top:-6px">O código de acesso é gerado automaticamente. Depois você pode trocá-lo em Gerenciar.</p>' +
      '<div class="grid2"><button class="btn claro" data-fechar>Cancelar</button><button class="btn vermelho" id="nSalvar">Cadastrar</button></div>');
    setTimeout(function () { $('nNome').focus(); }, 80);
    $('nSalvar').onclick = async function () {
      var n = $('nNome').value.trim(); if (n.length < 2) return API.toast('Digite o nome da filial', 'erro');
      this.disabled = true; this.textContent = 'Cadastrando…';
      try { await acaoAdmin({ action: 'adminNovaFilial', nome: n }, function (r) { return r.filial + ' cadastrada · código ' + r.codigo; }); fecharModal(); }
      catch (e) { API.toast(e.message, 'erro'); this.disabled = false; this.textContent = 'Cadastrar'; }
    };
  };

  /* ---------- Vendas para funcionários ---------- */
  function renderFuncionarios() {
    var fu = dados.funcionarios || { total: 0, livros: 0, vendas: 0, lista: [] }, cf = dados.config || {};
    $('lblFuncRegra').textContent = 'Preço especial ' + brl(cf.precoFuncionario || 60) + ' por livro, em qualquer quantidade. Os livros saem do estoque de ' + (cf.filialFuncionario || 'Matriz Barra da Tijuca') + '.';
    $('lblFuncResumo').innerHTML = fu.vendas ? fu.vendas + (fu.vendas === 1 ? ' venda' : ' vendas') + ' · ' + fu.livros + ' livros · ' + API.sigilo(brl(fu.total)) : '';
    $('listaFunc').innerHTML = fu.lista.length ? fu.lista.slice(0, 60).map(function (v) {
      var canc = v.status === 'CANCELADA';
      return '<li><div class="info' + (canc ? ' riscado' : '') + '"><b>' + esc(v.cliente) + '</b><span>' + v.qtd + (v.qtd === 1 ? ' livro' : ' livros') + ' · ' + esc(v.pagamento) + (v.parcelas > 1 ? ' ' + v.parcelas + 'x' : '') + ' · ' + esc(v.dataHora) + '</span></div>' +
        (canc ? '<span class="tag canc">Cancelada</span>' : '') + '<div class="valor mono' + (canc ? ' riscado' : '') + '">' + brl(v.total) + '</div>' +
        (canc || v.id === 'local' ? '' : '<button class="btn claro peq" data-canc="' + esc(v.id) + '" aria-label="Cancelar">✕</button>') + '</li>';
    }).join('') : '<li class="vazio">Nenhuma venda para funcionário no período.</li>';
    $('listaFunc').querySelectorAll('[data-canc]').forEach(function (b) { b.onclick = function () { cancelar(b.dataset.canc); }; });
  }

  $('btnVendaFunc').onclick = function () {
    if (!dados) return API.toast('Aguarde carregar o painel', 'erro');
    var cf = dados.config || {}, unit = cf.precoFuncionario || 60, filial = cf.filialFuncionario || 'Matriz Barra da Tijuca';
    var faixas = API.lerFaixas(cf.parcelamento), pags = cf.pagamentos || PAD.pagamentos;
    var fil = dados.filiais.filter(function (f) { return f.filial === filial; })[0];
    var st = { qtd: 1, pag: '', parc: 1 };
    abrirModal('<span class="sobre">Preço especial · ' + brl(unit) + ' por livro</span><h2 class="titulo" style="font-size:32px;margin:6px 0 14px">Venda para funcionário</h2>' +
      '<label class="campo"><span>Nome do funcionário</span><input id="fNome" class="input" maxlength="80" autocomplete="off" placeholder="Nome completo"></label>' +
      '<p class="pequeno" id="fAviso" style="margin:-6px 0 10px;color:var(--amarelo)"></p>' +
      '<label class="campo" style="margin-bottom:6px"><span>Quantidade</span></label>' +
      '<div class="qtd" style="margin:0 0 6px"><button class="menos" type="button">−</button><div class="n mono" id="fQtd">1</div><button class="mais" type="button">+</button></div>' +
      '<p class="pequeno" style="text-align:center;margin:0 0 14px">Sai do estoque de ' + esc(filial) + (fil ? ' · saldo atual: ' + fil.saldo : '') + '</p>' +
      '<label class="campo" style="margin-bottom:6px"><span>Forma de pagamento</span></label>' +
      '<div class="pagamentos" id="fPags">' + pags.map(function (p) { return '<button class="pag" type="button" data-fpag="' + esc(p) + '">' + esc(p) + '</button>'; }).join('') + '</div>' +
      '<div class="troco oculto" id="fBoxParc"><div class="linha" style="margin-top:0"><span>Parcelamento</span><span class="pequeno" id="fRegra"></span></div><div class="parcelas" id="fParcelas"></div></div>' +
      '<div class="troco oculto" id="fBoxTroco"><label class="campo" style="margin:0"><span>Valor recebido (opcional)</span><input id="fRec" class="input mono" inputmode="decimal" placeholder="0,00"></label><div class="linha"><span>Troco</span><span id="fTroco" class="mono">—</span></div></div>' +
      '<div class="linha-flex" style="margin:18px 0 12px"><span class="pequeno">Total</span><span class="spacer"></span><b class="mono" id="fTotal" style="font-family:Anton,Impact,sans-serif;font-size:30px;font-weight:400"></b></div>' +
      '<div class="grid2"><button class="btn claro" data-fechar type="button">Cancelar</button><button class="btn vermelho" id="fOk" type="button">Registrar venda</button></div>');
    function num(t) { t = String(t || '').replace(/[^\d,.]/g, ''); if (t.indexOf(',') >= 0) t = t.replace(/\./g, '').replace(',', '.'); return Number(t) || 0; }
    function atualizar() {
      var total = Math.round(unit * st.qtd * 100) / 100;
      $('fQtd').textContent = st.qtd; $('fTotal').textContent = brl(total);
      document.querySelectorAll('[data-fpag]').forEach(function (b) { b.classList.toggle('sel', b.dataset.fpag === st.pag); });
      var cred = API.ehCredito(st.pag), din = /dinheiro/i.test(st.pag);
      $('fBoxParc').classList.toggle('oculto', !cred); $('fBoxTroco').classList.toggle('oculto', !din);
      if (cred) {
        var max = API.maxParcelas(total, faixas); if (st.parc > max) st.parc = max;
        var h = '';
        for (var n = 1; n <= max; n++) h += '<button type="button" data-fparc="' + n + '"' + (n === st.parc ? ' class="sel"' : '') + '>' + (n === 1 ? 'À vista' : n + 'x') + '<small>' + brl(total / n) + '</small></button>';
        $('fParcelas').innerHTML = h;
        $('fRegra').textContent = max > 1 ? 'até ' + max + 'x sem juros' : 'parcela a partir de ' + brl(faixas[0][0]);
        document.querySelectorAll('[data-fparc]').forEach(function (b) { b.onclick = function () { st.parc = Number(b.dataset.fparc); atualizar(); }; });
      }
      if (din) { var r = num($('fRec').value); $('fTroco').textContent = r ? (r < total ? 'Faltam ' + brl(total - r) : brl(r - total)) : '—'; }
    }
    document.querySelector('#modal .menos').onclick = function () { st.qtd = Math.max(1, st.qtd - 1); atualizar(); };
    document.querySelector('#modal .mais').onclick = function () { st.qtd = Math.min(500, st.qtd + 1); atualizar(); };
    document.querySelectorAll('[data-fpag]').forEach(function (b) { b.onclick = function () { st.pag = b.dataset.fpag; st.parc = 1; atualizar(); }; });
    $('fRec').oninput = atualizar;
    $('fNome').oninput = function () {
      var ja = ((dados.funcionarios || {}).porPessoa || {})[this.value.trim().replace(/\s+/g, ' ').toLowerCase()];
      $('fAviso').textContent = ja ? 'Este nome já comprou ' + ja + (ja === 1 ? ' livro' : ' livros') + ' com preço de funcionário.' : '';
    };
    atualizar();
    setTimeout(function () { $('fNome').focus(); }, 80);
    $('fOk').onclick = async function () {
      var nome = $('fNome').value.trim();
      if (nome.length < 2) return API.toast('Informe o nome do funcionário', 'erro');
      if (!st.pag) return API.toast('Escolha a forma de pagamento', 'erro');
      var total = unit * st.qtd, rec = /dinheiro/i.test(st.pag) ? num($('fRec').value) : 0;
      if (rec && rec + 0.004 < total) return API.toast('Valor recebido menor que o total', 'erro');
      this.disabled = true; this.textContent = 'Registrando…';
      try {
        var r = await API.post({ action: 'adminVendaFuncionario', pin: sess.pin, venda: {
          id: 'F' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase(),
          funcionario: nome, qtd: st.qtd, pagamento: st.pag, parcelas: API.ehCredito(st.pag) ? st.parc : '', recebido: rec || '', vendedor: sess.nome,
          codigo: ((cf.produtos || [])[0] || {}).codigo } });
        fecharModal();
        API.toast('Venda registrada: ' + nome + ' · ' + brl(r.total) + (rec ? ' · troco ' + brl(rec - r.total) : ''), 'ok');
        // Mostra na hora, sem esperar o servidor; em seguida confirma com os dados oficiais
        if (!r.duplicada && dados) {
          var fu2 = dados.funcionarios = dados.funcionarios || { total: 0, livros: 0, vendas: 0, lista: [], porPagamento: {}, porPessoa: {} };
          var agora = new Date();
          fu2.lista.unshift({ id: 'local', cliente: nome, qtd: st.qtd, total: r.total, pagamento: st.pag, parcelas: r.parcelas, status: 'OK',
            dataHora: agora.toLocaleDateString('pt-BR') + ' ' + agora.toTimeString().slice(0, 5) });
          fu2.vendas++; fu2.livros += st.qtd; fu2.total = Math.round((fu2.total + r.total) * 100) / 100;
          fu2.porPagamento = fu2.porPagamento || {}; fu2.porPagamento[st.pag] = (fu2.porPagamento[st.pag] || 0) + r.total;
          var pn = nome.toLowerCase(); fu2.porPessoa = fu2.porPessoa || {}; fu2.porPessoa[pn] = (fu2.porPessoa[pn] || 0) + st.qtd;
          var fb = dados.filiais.filter(function (x) { return x.filial === (cf.filialFuncionario || 'Matriz Barra da Tijuca'); })[0];
          if (fb) { fb.vendidosTotal += st.qtd; fb.saldo -= st.qtd; }
          render();
        }
        carregar();
      } catch (e) { API.toast(e.message, 'erro'); this.disabled = false; this.textContent = 'Registrar venda'; }
    };
  };

  function renderVendas() {
    var f = $('fFilial').value;
    var vs = dados.vendas.filter(function (v) { return !f || v.filial === f; });
    // agrupa linhas da mesma venda
    var g = {}, ordem = [];
    vs.forEach(function (v) { if (!g[v.id]) { g[v.id] = Object.assign({}, v, { qtd: 0, total: 0 }); ordem.push(v.id); } g[v.id].qtd += v.qtd; g[v.id].total += v.total; });
    $('listaVendas').innerHTML = ordem.length ? ordem.slice(0, 120).map(function (id) {
      var v = g[id], canc = v.status === 'CANCELADA';
      return '<li><div class="info' + (canc ? ' riscado' : '') + '"><b>' + v.qtd + (v.qtd === 1 ? ' livro' : ' livros') + ' · ' + esc(v.pagamento) + (v.parcelas > 1 ? ' ' + v.parcelas + 'x' : '') + '</b><span>' + esc(v.dataHora) + ' · ' + esc(API.nomeFilial(v.filial)) + ' · ' + esc(v.vendedor) + (v.cliente ? ' · ' + esc(v.cliente) : '') + '</span></div>' +
        (canc ? '<span class="tag canc">Cancelada</span>' : '') + '<div class="valor mono' + (canc ? ' riscado' : '') + '">' + brl(v.total) + '</div>' +
        (canc ? '' : '<button class="btn claro peq" data-canc="' + esc(id) + '" aria-label="Cancelar">✕</button>') + '</li>';
    }).join('') : '<li class="vazio">Nenhuma venda no período.</li>';
    document.querySelectorAll('[data-canc]').forEach(function (b) { b.onclick = function () { cancelar(b.dataset.canc); }; });
  }
  $('fFilial').onchange = renderVendas;

  /* ---------- Movimentos ---------- */
  document.querySelectorAll('[data-acao]').forEach(function (b) { b.onclick = function () { formMov(b.dataset.acao); }; });

  function formMov(tipo, filial) {
    var filiais = dados ? dados.filiais.filter(function (f) { return f.ativa; }).map(function (f) { return f.filial; }) : PAD.filiais;
    var prods = (dados && dados.config.produtos) || PAD.produtos;
    var tipos = [
      ['ENTRADA', 'Entrada no estoque', 'Livros que chegaram da gráfica'],
      ['ENVIO', 'Enviar para filial', 'Sai do estoque central'],
      ['DEVOLUCAO', 'Devolução da filial', 'Volta para o estoque central'],
      ['AJUSTE_FILIAL', 'Ajuste na filial', 'Corrigir contagem (+ ou −)'],
      ['AJUSTE_CENTRAL', 'Ajuste no central', 'Perda, avaria, cortesia (+ ou −)']
    ];
    abrirModal('<span class="sobre">Estoque</span><h2 class="titulo" style="font-size:32px;margin:6px 0 14px">Movimentar livros</h2>' +
      '<div class="tipo-btns">' + tipos.map(function (t) { return '<button data-tipo="' + t[0] + '"><span>' + t[1] + '</span><small>' + t[2] + '</small></button>'; }).join('') + '</div>' +
      '<label class="campo" id="campoFilial"><span>Filial</span><select id="mFilial" class="input"><option value="">Escolha…</option>' + filiais.slice().sort(function (a, b) { return API.ehBarra(b) - API.ehBarra(a); }).map(function (f) { return '<option value="' + esc(f) + '">' + esc(API.nomeFilial(f)) + '</option>'; }).join('') + '</select></label>' +
      (prods.length > 1 ? '<label class="campo"><span>Produto</span><select id="mProd" class="input">' + prods.map(function (p) { return '<option value="' + esc(p.codigo) + '">' + esc(p.nome) + '</option>'; }).join('') + '</select></label>' : '') +
      '<label class="campo"><span id="lblQtd">Quantidade de livros</span><input id="mQtd" class="input mono" inputmode="numeric" placeholder="0"></label>' +
      '<p class="pequeno" id="mDica" style="margin-top:-6px"></p>' +
      '<label class="campo"><span>Observação (opcional)</span><input id="mObs" class="input" maxlength="140" placeholder="Ex.: nota fiscal 123, levado por João"></label>' +
      '<div class="grid2"><button class="btn claro" data-fechar>Cancelar</button><button class="btn vermelho" id="mSalvar">Registrar</button></div>');
    var tipoSel = tipo;
    function marcar() {
      document.querySelectorAll('[data-tipo]').forEach(function (b) { b.classList.toggle('sel', b.dataset.tipo === tipoSel); });
      var semFilial = tipoSel === 'ENTRADA' || tipoSel === 'AJUSTE_CENTRAL';
      $('campoFilial').classList.toggle('oculto', semFilial);
      var ajuste = tipoSel.indexOf('AJUSTE') === 0;
      $('lblQtd').textContent = ajuste ? 'Quantidade (use − para retirar, ex.: -2)' : 'Quantidade de livros';
      dica();
    }
    function dica() {
      var q = parseInt($('mQtd').value, 10) || 0, f = $('mFilial').value, txt = '';
      if (dados) {
        var c = dados.central.saldo, fil = dados.filiais.filter(function (x) { return x.filial === f; })[0];
        if (tipoSel === 'ENVIO') txt = 'Estoque central: ' + c + ' → ' + (c - q) + (fil ? ' · ' + f + ': ' + fil.saldo + ' → ' + (fil.saldo + q) : '');
        if (tipoSel === 'ENTRADA') txt = 'Estoque central: ' + c + ' → ' + (c + q);
        if (tipoSel === 'DEVOLUCAO') txt = 'Estoque central: ' + c + ' → ' + (c + q) + (fil ? ' · ' + f + ': ' + fil.saldo + ' → ' + (fil.saldo - q) : '');
        if (tipoSel === 'AJUSTE_FILIAL' && fil) txt = f + ': ' + fil.saldo + ' → ' + (fil.saldo + q);
        if (tipoSel === 'AJUSTE_CENTRAL') txt = 'Estoque central: ' + c + ' → ' + (c + q);
        if (tipoSel === 'ENVIO' && q > c) txt += ' (o estoque central ficará negativo)';
      }
      $('mDica').textContent = txt;
    }
    document.querySelectorAll('[data-tipo]').forEach(function (b) { b.onclick = function () { tipoSel = b.dataset.tipo; marcar(); }; });
    $('mQtd').oninput = dica; $('mFilial').onchange = dica;
    if (filial) $('mFilial').value = filial;
    marcar();
    setTimeout(function () { $('mQtd').focus(); }, 80);

    $('mSalvar').onclick = async function () {
      var q = parseInt(String($('mQtd').value).replace(/[^\d-]/g, ''), 10);
      if (!q) return API.toast('Informe a quantidade', 'erro');
      var precisaFilial = !(tipoSel === 'ENTRADA' || tipoSel === 'AJUSTE_CENTRAL');
      if (precisaFilial && !$('mFilial').value) return API.toast('Escolha a filial', 'erro');
      if (q < 0 && tipoSel.indexOf('AJUSTE') !== 0) return API.toast('Use um número positivo', 'erro');
      this.disabled = true;
      try {
        await API.post({ action: 'adminMovimento', pin: sess.pin, mov: { tipo: tipoSel, filial: $('mFilial').value, qtd: q, codigo: $('mProd') ? $('mProd').value : (prods[0] && prods[0].codigo), responsavel: sess.nome, obs: $('mObs').value.trim() } });
        fecharModal(); API.toast('Registrado', 'ok'); carregar();
      } catch (e) { API.toast(e.message, 'erro'); this.disabled = false; }
    };
  }

  async function excluirMov(id) {
    if (!confirm('Excluir este movimento? O saldo será recalculado.')) return;
    try { await API.post({ action: 'adminExcluirMov', pin: sess.pin, id: id }); API.toast('Movimento excluído', 'ok'); carregar(); }
    catch (e) { API.toast(e.message, 'erro'); }
  }

  function cancelar(id) {
    abrirModal('<h2 class="titulo" style="font-size:30px;margin-bottom:10px">Cancelar venda?</h2><p class="pequeno">Fica na planilha marcada como cancelada e sai dos totais.</p>' +
      '<label class="campo"><span>Motivo</span><input id="cMotivo" class="input" maxlength="120"></label>' +
      '<div class="grid2"><button class="btn claro" data-fechar>Voltar</button><button class="btn vermelho" id="cOk">Cancelar venda</button></div>');
    $('cOk').onclick = async function () {
      var m = $('cMotivo').value.trim(); if (!m) return API.toast('Informe o motivo', 'erro');
      this.disabled = true;
      try { await API.post({ action: 'adminCancelar', pin: sess.pin, id: id, por: sess.nome, motivo: m }); fecharModal(); API.toast('Venda cancelada', 'ok'); carregar(); }
      catch (e) { API.toast(e.message, 'erro'); this.disabled = false; }
    };
  }

  /* ---------- CSV ---------- */
  $('btnCsv').onclick = function () {
    if (!dados) return;
    var pags = dados.config.pagamentos || [];
    var linhas = [['Filial', 'Enviados', 'Vendidos', 'Saldo', 'Livros no período', 'Faturamento no período'].concat(pags)];
    dados.filiais.forEach(function (f) {
      linhas.push([API.nomeFilial(f.filial), f.enviados - f.devolvidos + f.ajustes, f.vendidosTotal, f.saldo, f.livros, f.total.toFixed(2).replace('.', ',')]
        .concat(pags.map(function (p) { return (f.porPagamento[p] || 0).toFixed(2).replace('.', ','); })));
    });
    var csv = '\ufeff' + linhas.map(function (l) { return l.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(';'); }).join('\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    var r = intervalo(); a.download = 'filiais-' + (r[0] || 'inicio') + '_' + (r[1] || API.hojeISO()) + '.csv';
    a.click();
  };

  /* ---------- Modal ---------- */
  function abrirModal(html) { $('modalConteudo').innerHTML = html; $('modal').classList.remove('oculto');
    $('modalConteudo').querySelectorAll('[data-fechar]').forEach(function (b) { b.onclick = fecharModal; }); }
  function fecharModal() { $('modal').classList.add('oculto'); }
  $('modal').addEventListener('click', function (e) { if (e.target === $('modal')) fecharModal(); });

  if (sess && sess.pin) telaAdmin(); else telaLogin();
  // Atualização automática: a cada 15 s com o app aberto, e na hora ao voltar para o app ou à internet
  setInterval(function () { if (sess && !document.hidden) carregar(); }, 15000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden && sess && Date.now() - ultimaAtualizacao > 5000) carregar(); });
  window.addEventListener('focus', function () { if (sess && Date.now() - ultimaAtualizacao > 5000) carregar(); });
  window.addEventListener('online', function () { if (sess) carregar(); });
  $('lblAtualizado').onclick = function () { carregar(); };
})();
