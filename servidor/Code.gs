/**
 * PDV "Fechado Para Balanço" — servidor (Google Apps Script)
 * Cole este código em: Planilha > Extensões > Apps Script
 * Depois: Implantar > Nova implantação > App da Web
 *   Executar como: Eu | Quem pode acessar: Qualquer pessoa
 */

var TZ = 'America/Sao_Paulo';
var PLANILHA_ID = '14vWM0spxepOWrlor-Ov2B1Yh6g4dwXjNwc4fNtqpZ2Q';
function planilha_() { return SpreadsheetApp.getActive() || SpreadsheetApp.openById(PLANILHA_ID); }
var ABAS = {
  VENDAS: 'Vendas',
  MOV: 'Movimentos',
  PRODUTOS: 'Produtos',
  FILIAIS: 'Filiais',
  CONFIG: 'Config',
  RESUMO: 'Resumo',
  DIARIO: 'Diário'
};
var CAB_VENDAS = ['ID Venda', 'Data/Hora', 'Data', 'Filial', 'Vendedor', 'Código', 'Produto', 'Qtd',
  'Preço unit.', 'Total', 'Pagamento', 'Valor recebido', 'Troco', 'Cliente', 'Telefone', 'Status',
  'Cancelado por', 'Motivo do cancelamento', 'Dispositivo', 'Parcelas', 'Tipo de venda'];
var TIPO_FUNCIONARIO = 'FUNCIONÁRIO';
var CONFIG_PRECO_FUNC = 'Preço funcionário (R$ por livro)';
var CONFIG_FILIAL_FUNC = 'Estoque das vendas para funcionário';
var CONFIG_PARCELAS = 'Parcelamento no crédito (a partir de R$:parcelas)';
var PARCELAS_PADRAO = '100:2, 150:3, 200:4, 500:6';
var CAB_MOV = ['ID', 'Data/Hora', 'Data', 'Tipo', 'Filial', 'Código', 'Produto', 'Qtd', 'Responsável', 'Observação'];
var TIPOS_MOV = ['ENTRADA', 'ENVIO', 'DEVOLUCAO', 'AJUSTE_FILIAL', 'AJUSTE_CENTRAL'];

/* ---------------- Menu ---------------- */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('PDV')
    .addItem('Preparar / reparar planilha', 'setup')
    .addItem('Atualizar abas Resumo e Diário', 'atualizarResumo')
    .addItem('Gerar códigos das filiais novas', 'gerarCodigosFaltantes')
    .addToUi();
}

/* ---------------- HTTP ---------------- */
function doGet(e) {
  var p = (e && e.parameter) || {};
  try {
    if (p.action === 'config') {
      checarChave_(p.chave);
      return json_(Object.assign({ ok: true }, getConfigPublica_(), { saldos: saldosPorFilial_() }));
    }
    return json_({ ok: true, app: 'PDV Fechado Para Balanço', hora: agora_() });
  } catch (err) {
    return json_({ ok: false, erro: String(err.message || err) });
  }
}

var ACOES_QUE_GRAVAM = { venda: 1, lote: 1, cancelar: 1, adminMovimento: 1, adminExcluirMov: 1, adminCancelar: 1, adminVendaFuncionario: 1,
  adminNovoCodigo: 1, adminDefinirCodigo: 1, adminNovaFilial: 1, adminAtivarFilial: 1 };

function doPost(e) {
  var body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, erro: 'JSON inválido' });
  }
  // Consultas rodam livres; só o que grava na planilha entra na fila (um de cada vez)
  var lock = null;
  try {
    checarChave_(body.chave);
    if (ACOES_QUE_GRAVAM[body.action]) {
      lock = LockService.getScriptLock();
      if (!lock.tryLock(25000)) { lock = null; return json_({ ok: false, erro: 'OCUPADO', tentarDeNovo: true }); }
    }
    switch (body.action) {
      case 'loginFilial': checarFilial_(body.filial, body.codigo); return json_({ ok: true });
      case 'venda': return json_(registrarLote_([{ tipo: 'venda', venda: body.venda, codigo: body.codigo }]).resultados[0]);
      case 'lote': return json_(registrarLote_(body.itens || []));
      case 'cancelar': checarFilial_(body.filial, body.codigo); return json_(cancelarVenda_(body.id, body.por, body.motivo, false, body.filial));
      case 'resumoFilial': checarFilial_(body.filial, body.codigo); return json_(resumoFilial_(body.filial, body.data));
      case 'adminLogin': checarPin_(body.pin); return json_({ ok: true });
      case 'adminPainel': checarPin_(body.pin); return json_(painelAdmin_(body.de, body.ate));
      case 'adminMovimento': checarPin_(body.pin); return json_(registrarMovimento_(body.mov));
      case 'adminExcluirMov': checarPin_(body.pin); return json_(excluirMovimento_(body.id));
      case 'adminCancelar': checarPin_(body.pin); return json_(cancelarVenda_(body.id, body.por, body.motivo, true));
      case 'adminNovoCodigo': checarPin_(body.pin); return json_(novoCodigo_(body.filial));
      case 'adminDefinirCodigo': checarPin_(body.pin); return json_(definirCodigo_(body.filial, body.codigo));
      case 'adminNovaFilial': checarPin_(body.pin); return json_(novaFilial_(body.nome));
      case 'adminAtivarFilial': checarPin_(body.pin); return json_(ativarFilial_(body.filial, body.ativa));
      case 'adminVendaFuncionario': checarPin_(body.pin); return json_(vendaFuncionario_(body.venda));
      default: return json_({ ok: false, erro: 'Ação desconhecida' });
    }
  } catch (err) {
    var msg = String(err.message || err);
    // Limites momentâneos do Google: o app tenta de novo sozinho
    var temporario = /too many|demasiad|muitas vezes|Service invoked|timed out|tempo limite|Lock|Serviço indisponível|unavailable|try again/i.test(msg);
    return json_({ ok: false, erro: msg, tentarDeNovo: temporario });
  } finally {
    if (lock) { try { SpreadsheetApp.flush(); lock.releaseLock(); } catch (x) {} }
  }
}

/* ---------------- Vendas ---------------- */
/** Monta as linhas de uma venda (sem gravar). Devolve null se o ID já existe. */
function linhasVenda_(v, ids) {
  if (!v || !v.id) throw new Error('Venda sem ID');
  if (!v.filial) throw new Error('Filial não informada');
  if (!v.vendedor) throw new Error('Nome de quem vendeu não informado');
  if (!v.itens || !v.itens.length) throw new Error('Venda sem itens');
  if (ids[String(v.id)]) return null; // reenvio da fila offline: já gravada

  var produtos = mapaProdutos_();
  var quando = v.quando ? new Date(v.quando) : new Date();
  if (isNaN(quando.getTime())) quando = new Date();
  var dia = Utilities.formatDate(quando, TZ, 'yyyy-MM-dd'); // texto ISO: a planilha converte em data sem erro de fuso
  var linhas = [];
  var totalVenda = 0;

  v.itens.forEach(function (it) {
    var prod = produtos[String(it.codigo)];
    if (!prod) throw new Error('Produto não encontrado: ' + it.codigo);
    var qtd = Math.floor(Number(it.qtd));
    if (!(qtd > 0)) throw new Error('Quantidade inválida');
    var unit = precoUnitario_(prod, qtd);
    var total = arred_(unit * qtd);
    totalVenda += total;
    linhas.push([String(v.id), quando, dia, v.filial, v.vendedor, prod.codigo, prod.nome, qtd, unit, total,
      v.pagamento || '', '', '', v.cliente || '', v.telefone || '', 'OK', '', '', v.dispositivo || '', '', '']);
  });

  totalVenda = arred_(totalVenda);
  // Parcelas: só no crédito; nunca acima do permitido para o valor da venda
  if (/cr[eé]dito/i.test(String(v.pagamento || ''))) {
    var parc = Math.max(1, Math.min(Math.floor(Number(v.parcelas)) || 1, maxParcelas_(totalVenda)));
    linhas.forEach(function (l) { l[19] = parc; });
  }
  if (v.pagamento === 'Dinheiro' && Number(v.recebido) > 0) {
    linhas[0][11] = Number(v.recebido);
    linhas[0][12] = arred_(Number(v.recebido) - totalVenda);
  }
  return { linhas: linhas, total: totalVenda };
}

/** IDs de venda já gravados (lidos uma vez por pedido) */
/** Garante que a aba Vendas tem todas as colunas (ex.: Parcelas, criada depois) */
function garantirColunasVendas_() {
  return memo_('colunasVendas', function () {
    var sh = aba_(ABAS.VENDAS);
    if (sh.getMaxColumns() < CAB_VENDAS.length) sh.insertColumnsAfter(sh.getMaxColumns(), CAB_VENDAS.length - sh.getMaxColumns());
    var cab = sh.getRange(1, 1, 1, CAB_VENDAS.length).getValues()[0];
    var mudou = false;
    CAB_VENDAS.forEach(function (t, i) { if (String(cab[i]) === '') { sh.getRange(1, i + 1).setValue(t); mudou = true; } });
    if (mudou) estilo_(sh, CAB_VENDAS.length);
    return true;
  });
}

/** Parcelamento máximo para um valor, pela regra da aba Config */
function faixasParcelas_() {
  var txt = String(lerConfig_()[CONFIG_PARCELAS] || PARCELAS_PADRAO);
  var f = txt.split(/[,;]/).map(function (p) {
    var m = p.replace(/R\$|\s/g, '').replace(',', '.').split(/[:=x]/i);
    return [Number(m[0]), parseInt(m[1], 10)];
  }).filter(function (x) { return x[0] > 0 && x[1] > 1; });
  return f.length ? f : [[100, 2], [150, 3], [200, 4], [500, 6]];
}
function maxParcelas_(total) {
  var n = 1;
  faixasParcelas_().forEach(function (f) { if (total + 0.004 >= f[0]) n = Math.max(n, f[1]); });
  return n;
}

function idsVendas_() {
  return memo_('ids', function () {
    var sh = aba_(ABAS.VENDAS), m = {};
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach(function (r) { if (r[0] !== '') m[String(r[0])] = 1; });
    return m;
  });
}

/**
 * Grava várias vendas/cancelamentos de uma vez (fila offline do caixa).
 * As vendas são juntadas e escritas num único bloco na planilha.
 */
function registrarLote_(itens) {
  var sh = aba_(ABAS.VENDAS);
  garantirColunasVendas_();
  var ids = idsVendas_();
  var pendentes = [];
  var resultados = [];
  function gravar() {
    if (!pendentes.length) return;
    sh.getRange(sh.getLastRow() + 1, 1, pendentes.length, CAB_VENDAS.length).setValues(pendentes);
    pendentes = [];
    esquecer_('vendas');
  }
  (itens || []).slice(0, 200).forEach(function (it) {
    try {
      if (it.tipo === 'cancelar') {
        gravar();
        checarFilial_(it.filial, it.codigo);
        resultados.push(cancelarVenda_(it.id, it.por, it.motivo, false, it.filial));
        return;
      }
      var v = it.venda || {};
      checarFilial_(v.filial, it.codigo);
      var r = linhasVenda_(v, ids);
      if (!r) { resultados.push({ ok: true, id: v.id, duplicada: true }); return; }
      r.linhas.forEach(function (l) { pendentes.push(l); });
      ids[String(v.id)] = 1;
      resultados.push({ ok: true, id: v.id, total: r.total });
    } catch (err) {
      resultados.push({ ok: false, erro: String(err.message || err) });
    }
  });
  gravar();
  return { ok: true, resultados: resultados };
}

/**
 * Venda com preço especial para funcionário (só pelo Admin).
 * Preço fixo por livro (aba Config), sai do estoque da filial definida na Config (padrão: Matriz Barra da Tijuca).
 */
function vendaFuncionario_(v) {
  if (!v || !v.id) throw new Error('Venda sem ID');
  var nome = String(v.funcionario || '').trim().replace(/\s+/g, ' ');
  if (nome.length < 2) throw new Error('Informe o nome do funcionário');
  var qtd = Math.floor(Number(v.qtd));
  if (!(qtd > 0) || qtd > 500) throw new Error('Quantidade inválida');
  if (!v.pagamento) throw new Error('Escolha a forma de pagamento');
  garantirColunasVendas_();
  var ids = idsVendas_();
  if (ids[String(v.id)]) return { ok: true, id: v.id, duplicada: true };
  var cfg = getConfigPublica_();
  var unit = cfg.precoFuncionario, filial = cfg.filialFuncionario;
  var prods = mapaProdutos_();
  var prod = prods[String(v.codigo)] || prods[Object.keys(prods)[0]];
  if (!prod) throw new Error('Cadastre um produto na aba Produtos');
  var total = arred_(unit * qtd);
  var quando = new Date();
  var dia = Utilities.formatDate(quando, TZ, 'yyyy-MM-dd');
  var parc = '';
  if (/cr[eé]dito/i.test(String(v.pagamento))) parc = Math.max(1, Math.min(Math.floor(Number(v.parcelas)) || 1, maxParcelas_(total)));
  var linha = [String(v.id), quando, dia, filial, String(v.vendedor || 'Admin') + ' (admin)', prod.codigo, prod.nome, qtd, unit, total,
    v.pagamento, '', '', nome, v.telefone || '', 'OK', '', '', 'Admin', parc, TIPO_FUNCIONARIO];
  if (/dinheiro/i.test(v.pagamento) && Number(v.recebido) > 0) { linha[11] = Number(v.recebido); linha[12] = arred_(Number(v.recebido) - total); }
  var sh = aba_(ABAS.VENDAS);
  sh.getRange(sh.getLastRow() + 1, 1, 1, CAB_VENDAS.length).setValues([linha]);
  esquecer_('vendas');
  return { ok: true, id: v.id, total: total, unit: unit, filial: filial, parcelas: parc };
}

function cancelarVenda_(id, por, motivo, admin, filial) {
  if (!id) throw new Error('ID não informado');
  var sh = aba_(ABAS.VENDAS);
  if (sh.getLastRow() < 2) throw new Error('Venda não encontrada');
  var ids = sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues();
  var n = 0;
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      if (!admin && filial && String(ids[i][3]) !== String(filial)) throw new Error('Esta venda é de outra filial');
      sh.getRange(i + 2, 16, 1, 3).setValues([['CANCELADA', (por || '') + (admin ? ' (admin)' : ''), motivo || '']]);
      n++;
      esquecer_('vendas');
    }
  }
  if (!n) throw new Error('Venda não encontrada');
  return { ok: true, id: id };
}

function resumoFilial_(filial, data) {
  var hoje = data || Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var vendas = lerVendas_();
  var r = { ok: true, filial: filial, data: hoje, livros: 0, total: 0, vendas: 0, porPagamento: {}, lista: [] };
  var vistos = {};
  vendas.forEach(function (v) {
    if (v.filial !== filial || v.data !== hoje || v.tipo === TIPO_FUNCIONARIO) return;
    var item = { id: v.id, hora: v.hora, vendedor: v.vendedor, qtd: v.qtd, total: v.total, pagamento: v.pagamento, parcelas: v.parcelas, cliente: v.cliente, status: v.status };
    r.lista.push(item);
    if (v.status === 'CANCELADA') return;
    r.livros += v.qtd;
    r.total += v.total;
    r.porPagamento[v.pagamento] = arred_((r.porPagamento[v.pagamento] || 0) + v.total);
    if (!vistos[v.id]) { vistos[v.id] = 1; r.vendas++; }
  });
  r.total = arred_(r.total);
  r.saldo = (saldosPorFilial_()[filial] || 0);
  r.lista.reverse();
  return r;
}

/* ---------------- Estoque ---------------- */
function registrarMovimento_(m) {
  if (!m) throw new Error('Movimento vazio');
  var tipo = String(m.tipo || '').toUpperCase();
  if (TIPOS_MOV.indexOf(tipo) < 0) throw new Error('Tipo inválido');
  var qtd = Math.floor(Number(m.qtd));
  if (!qtd) throw new Error('Quantidade inválida');
  if ((tipo === 'ENTRADA' || tipo === 'ENVIO' || tipo === 'DEVOLUCAO') && qtd < 0) throw new Error('Use quantidade positiva');
  if ((tipo === 'ENVIO' || tipo === 'DEVOLUCAO' || tipo === 'AJUSTE_FILIAL') && !m.filial) throw new Error('Escolha a filial');
  var prods = mapaProdutos_();
  var prod = prods[String(m.codigo)] || prods[Object.keys(prods)[0]];
  if (!prod) throw new Error('Cadastre um produto na aba Produtos');
  var quando = new Date();
  var dia = Utilities.formatDate(quando, TZ, 'yyyy-MM-dd'); // texto ISO: a planilha converte em data sem erro de fuso
  var id = 'M' + Utilities.formatDate(quando, TZ, 'yyMMddHHmmss') + Math.floor(Math.random() * 1000);
  var filial = (tipo === 'ENTRADA' || tipo === 'AJUSTE_CENTRAL') ? 'Estoque central' : m.filial;
  aba_(ABAS.MOV).appendRow([id, quando, dia, tipo, filial, prod.codigo, prod.nome, qtd, m.responsavel || '', m.obs || '']);
  esquecer_('movs');
  return { ok: true, id: id };
}

function excluirMovimento_(id) {
  var sh = aba_(ABAS.MOV);
  if (sh.getLastRow() < 2) throw new Error('Movimento não encontrado');
  var ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === String(id)) { sh.deleteRow(i + 2); esquecer_('movs'); return { ok: true }; }
  }
  throw new Error('Movimento não encontrado');
}

/** Saldo de livros em cada filial = enviados - devolvidos + ajustes - vendidos */
function saldosPorFilial_() {
  var s = {};
  lerMovimentos_().forEach(function (m) {
    if (m.tipo === 'ENVIO' || m.tipo === 'AJUSTE_FILIAL') s[m.filial] = (s[m.filial] || 0) + m.qtd;
    if (m.tipo === 'DEVOLUCAO') s[m.filial] = (s[m.filial] || 0) - m.qtd;
  });
  lerVendas_().forEach(function (v) {
    if (v.status !== 'CANCELADA') s[v.filial] = (s[v.filial] || 0) - v.qtd;
  });
  return s;
}

function painelAdmin_(de, ate) {
  var filiais = lerFiliais_();
  var vendas = lerVendas_();
  var movs = lerMovimentos_();
  var codigos = mapaCodigos_();
  var nomes = {};
  filiais.forEach(function (f) { nomes[f] = 1; });
  vendas.forEach(function (v) { nomes[v.filial] = 1; });
  movs.forEach(function (m) { if (m.filial !== 'Estoque central') nomes[m.filial] = 1; });

  var porFilial = {};
  Object.keys(nomes).forEach(function (f) {
    porFilial[f] = { filial: f, codigo: codigos[f] || '', ativa: filiais.indexOf(f) >= 0, enviados: 0, devolvidos: 0, ajustes: 0,
      vendidosTotal: 0, saldo: 0, livros: 0, total: 0, vendas: 0, porPagamento: {}, ultimaVenda: '' };
  });
  var central = { entradas: 0, enviados: 0, devolvidos: 0, ajustes: 0, saldo: 0 };

  movs.forEach(function (m) {
    var f = porFilial[m.filial];
    if (m.tipo === 'ENTRADA') central.entradas += m.qtd;
    if (m.tipo === 'AJUSTE_CENTRAL') central.ajustes += m.qtd;
    if (m.tipo === 'ENVIO') { central.enviados += m.qtd; if (f) f.enviados += m.qtd; }
    if (m.tipo === 'DEVOLUCAO') { central.devolvidos += m.qtd; if (f) f.devolvidos += m.qtd; }
    if (m.tipo === 'AJUSTE_FILIAL' && f) f.ajustes += m.qtd;
  });
  central.saldo = central.entradas + central.ajustes - central.enviados + central.devolvidos;

  var totais = { livros: 0, total: 0, vendas: 0, porPagamento: {} };
  var func = { livros: 0, total: 0, vendas: 0, porPagamento: {}, lista: [], porPessoa: {} };
  var vistosF = {};
  var vistos = {};
  var ultimas = [];
  vendas.forEach(function (v) {
    var f = porFilial[v.filial];
    if (v.status !== 'CANCELADA') f.vendidosTotal += v.qtd;
    var noPeriodo = (!de || v.data >= de) && (!ate || v.data <= ate);
    if (v.tipo === TIPO_FUNCIONARIO) {
      if (v.status !== 'CANCELADA') { var pn = v.cliente.trim().toLowerCase(); func.porPessoa[pn] = (func.porPessoa[pn] || 0) + v.qtd; }
      if (!noPeriodo) return;
      func.lista.push(v);
      if (v.status === 'CANCELADA') return;
      func.livros += v.qtd; func.total += v.total;
      func.porPagamento[v.pagamento] = arred_((func.porPagamento[v.pagamento] || 0) + v.total);
      if (!vistosF[v.id]) { vistosF[v.id] = 1; func.vendas++; }
      return;
    }
    if (v.data > (f.ultimaVenda || '')) f.ultimaVenda = v.data;
    if (!noPeriodo) return;
    ultimas.push(v);
    if (v.status === 'CANCELADA') return;
    f.livros += v.qtd; f.total += v.total;
    f.porPagamento[v.pagamento] = arred_((f.porPagamento[v.pagamento] || 0) + v.total);
    totais.livros += v.qtd; totais.total += v.total;
    totais.porPagamento[v.pagamento] = arred_((totais.porPagamento[v.pagamento] || 0) + v.total);
    if (!vistos[v.id]) { vistos[v.id] = 1; f.vendas++; totais.vendas++; }
  });

  var lista = Object.keys(porFilial).map(function (k) {
    var f = porFilial[k];
    f.saldo = f.enviados - f.devolvidos + f.ajustes - f.vendidosTotal;
    f.total = arred_(f.total);
    return f;
  }).sort(function (a, b) { return b.total - a.total || a.filial.localeCompare(b.filial); });

  totais.total = arred_(totais.total);
  func.total = arred_(func.total);
  func.lista = func.lista.slice(-150).reverse();
  var emFiliais = lista.reduce(function (a, f) { return a + f.saldo; }, 0);

  return {
    ok: true, de: de || '', ate: ate || '', central: central, emFiliais: emFiliais,
    totais: totais, funcionarios: func, filiais: lista,
    movimentos: movs.slice(-80).reverse(),
    vendas: ultimas.slice(-150).reverse(),
    config: getConfigPublica_(),
    igrejas: lerTodasFiliais_().map(function (f) { return { filial: f.filial, ativa: f.ativa, codigo: f.codigo }; })
  };
}

/* ---------------- Leitura ---------------- */
function lerVendas_() { return memo_('vendas', lerVendasPlanilha_); }
function lerVendasPlanilha_() {
  var sh = aba_(ABAS.VENDAS);
  garantirColunasVendas_();
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, CAB_VENDAS.length).getValues()
    .filter(function (r) { return r[0] !== ''; })
    .map(function (r) {
      return {
        id: String(r[0]), hora: fmt_(r[1], 'HH:mm'), dataHora: fmt_(r[1], 'dd/MM/yyyy HH:mm'), data: fmt_(r[2] || r[1], 'yyyy-MM-dd'),
        filial: String(r[3]), vendedor: String(r[4]), codigo: String(r[5]), produto: String(r[6]),
        qtd: Number(r[7]) || 0, unit: Number(r[8]) || 0, total: Number(r[9]) || 0, pagamento: String(r[10]),
        cliente: String(r[13]), status: String(r[15] || 'OK'), parcelas: Number(r[19]) || '', tipo: String(r[20] || '')
      };
    });
}

function lerMovimentos_() { return memo_('movs', lerMovimentosPlanilha_); }
function lerMovimentosPlanilha_() {
  var sh = aba_(ABAS.MOV);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, CAB_MOV.length).getValues()
    .filter(function (r) { return r[0] !== '' || r[3] !== ''; })
    .map(function (r) {
      return {
        id: String(r[0]), dataHora: fmt_(r[1], 'dd/MM/yyyy HH:mm'), data: fmt_(r[2] || r[1], 'yyyy-MM-dd'),
        tipo: String(r[3]).toUpperCase(), filial: String(r[4]), codigo: String(r[5]), produto: String(r[6]),
        qtd: Number(r[7]) || 0, responsavel: String(r[8]), obs: String(r[9])
      };
    });
}

function lerFiliais_() {
  return lerTodasFiliais_().filter(function (f) { return f.ativa; }).map(function (f) { return f.filial; });
}

function mapaProdutos_() { return emCache_('produtos', mapaProdutosPlanilha_); }
function mapaProdutosPlanilha_() {
  var sh = aba_(ABAS.PRODUTOS);
  var m = {};
  if (sh.getLastRow() < 2) return m;
  sh.getRange(2, 1, sh.getLastRow() - 1, 7).getValues().forEach(function (r) {
    if (!String(r[0]).trim()) return;
    var ativo = String(r[6]).toUpperCase();
    m[String(r[0]).trim()] = {
      codigo: String(r[0]).trim(), nome: String(r[1]), autor: String(r[2]),
      preco1: Number(r[3]) || 0, preco2: Number(r[4]) || Number(r[3]) || 0, preco3: Number(r[5]) || Number(r[4]) || Number(r[3]) || 0,
      ativo: !(ativo === 'NÃO' || ativo === 'NAO')
    };
  });
  return m;
}

/** Regra da promoção: 1 un = preço cheio; 2 un = preço de 2; 3 ou mais = preço de 3+ (valores por livro) */
function precoUnitario_(p, qtd) {
  if (qtd >= 3) return p.preco3;
  if (qtd === 2) return p.preco2;
  return p.preco1;
}

function lerConfig_() { return emCache_('config', lerConfigPlanilha_); }
function lerConfigPlanilha_() {
  var sh = aba_(ABAS.CONFIG);
  var c = {};
  if (sh.getLastRow() < 2) return c;
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) { c[String(r[0]).trim()] = r[1]; });
  return c;
}

function getConfigPublica_() {
  var c = lerConfig_();
  var prods = mapaProdutos_();
  return {
    filiais: lerFiliais_(),
    produtos: Object.keys(prods).map(function (k) { return prods[k]; }).filter(function (p) { return p.ativo; }),
    pagamentos: String(c['Formas de pagamento'] || 'Pix, Dinheiro, Cartão de débito, Cartão de crédito')
      .split(',').map(function (s) { return s.trim(); }).filter(String),
    alertaEstoque: Number(c['Alerta de estoque baixo (livros)']) || 5,
    parcelamento: String(c[CONFIG_PARCELAS] || PARCELAS_PADRAO),
    precoFuncionario: Number(c[CONFIG_PRECO_FUNC]) || 60,
    filialFuncionario: String(c[CONFIG_FILIAL_FUNC] || 'Matriz Barra da Tijuca')
  };
}

function checarChave_(chave) {
  var c = lerConfig_();
  var esperada = String(c['Chave do app'] || '').trim();
  if (esperada && String(chave || '').trim() !== esperada) throw new Error('Chave do app inválida');
}

/** Código de acesso de cada filial (coluna C da aba Filiais) */
function mapaCodigos_() {
  var m = {};
  lerTodasFiliais_().forEach(function (f) { m[f.filial] = f.codigo; });
  return m;
}

function checarFilial_(filial, codigo) {
  if (!filial) throw new Error('Filial não informada');
  var f = lerTodasFiliais_().filter(function (x) { return x.filial === String(filial).trim(); })[0];
  if (!f) throw new Error('Filial não encontrada');
  if (!f.ativa) throw new Error('Esta igreja está desativada no PDV. Fale com o administrador.');
  var esperado = f.codigo;
  if (!esperado) throw new Error('CODIGO: Esta filial ainda não tem código. Peça ao administrador.');
  var cache = CacheService.getScriptCache();
  var chave = 'erros_' + Utilities.base64EncodeWebSafe(String(filial));
  var erros = Number(cache.get(chave) || 0);
  if (erros >= 10) throw new Error('Muitas tentativas com código errado nesta filial. Aguarde 15 minutos.');
  if (String(codigo || '').trim() !== esperado) {
    cache.put(chave, String(erros + 1), 900);
    throw new Error('CODIGO: Código da filial incorreto');
  }
}

/** Troca o código de TODAS as filiais (use pelo editor do Apps Script) */
function regerarTodosOsCodigos() {
  var sh = aba_(ABAS.FILIAIS);
  if (sh.getLastRow() < 2) return;
  sh.getRange(2, 3, sh.getLastRow() - 1, 1).clearContent();
  gerarCodigosFaltantes();
}

function gerarCodigo_(usados) {
  var c;
  do { c = String(Math.floor(1000 + Math.random() * 9000)); } while (usados[c]);
  usados[c] = 1;
  return c;
}

/** Preenche o código das filiais que ainda não têm */
function gerarCodigosFaltantes() {
  var sh = aba_(ABAS.FILIAIS);
  if (String(sh.getRange(1, 3).getValue()) === '') sh.getRange(1, 3).setValue('Código de acesso');
  estilo_(sh, 3);
  if (sh.getLastRow() < 2) return;
  var rng = sh.getRange(2, 1, sh.getLastRow() - 1, 3);
  var v = rng.getValues();
  var usados = {};
  v.forEach(function (r) { if (String(r[2]).trim()) usados[String(r[2]).trim()] = 1; });
  sh.getRange(2, 3, v.length, 1).setNumberFormat('@');
  var out = v.map(function (r) { return [String(r[0]).trim() && !String(r[2]).trim() ? gerarCodigo_(usados) : String(r[2]).trim()]; });
  sh.getRange(2, 3, out.length, 1).setValues(out);
  limparCache_();
}

/** Todas as filiais da aba, ativas ou não, com a linha de cada uma */
function lerTodasFiliais_(fresco) {
  if (fresco) { limparCache_(); return lerTodasFiliaisPlanilha_(); }
  return emCache_('filiais', lerTodasFiliaisPlanilha_);
}
function lerTodasFiliaisPlanilha_() {
  var sh = aba_(ABAS.FILIAIS);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().map(function (r, i) {
    var a = String(r[1]).trim().toUpperCase();
    return { filial: String(r[0]).trim(), ativa: !(a === 'NÃO' || a === 'NAO'), codigo: String(r[2]).trim(), linha: i + 2 };
  }).filter(function (f) { return f.filial; });
}

function acharFilial_(filial) {
  var f = lerTodasFiliais_(true).filter(function (x) { return x.filial === String(filial || '').trim(); })[0];
  if (!f) throw new Error('Igreja não encontrada');
  return f;
}

function definirCodigo_(filial, codigo) {
  codigo = String(codigo || '').trim();
  if (!/^\d{4}$/.test(codigo)) throw new Error('O código precisa ter 4 números');
  var f = acharFilial_(filial);
  var outra = lerTodasFiliais_().filter(function (x) { return x.codigo === codigo && x.filial !== f.filial; })[0];
  if (outra) throw new Error('Esse código já é usado por ' + outra.filial);
  aba_(ABAS.FILIAIS).getRange(f.linha, 3).setNumberFormat('@').setValue(codigo);
  limparCache_();
  return { ok: true, filial: f.filial, codigo: codigo };
}

function novaFilial_(nome) {
  nome = String(nome || '').trim().replace(/\s+/g, ' ');
  if (nome.length < 2) throw new Error('Digite o nome da igreja');
  var todas = lerTodasFiliais_(true);
  if (todas.some(function (x) { return x.filial.toLowerCase() === nome.toLowerCase(); })) throw new Error('Essa igreja já existe');
  var usados = {};
  todas.forEach(function (x) { if (x.codigo) usados[x.codigo] = 1; });
  var c = gerarCodigo_(usados);
  var sh = aba_(ABAS.FILIAIS);
  var linha = sh.getLastRow() + 1;
  sh.getRange(linha, 3).setNumberFormat('@');
  sh.getRange(linha, 1, 1, 3).setValues([[nome, 'SIM', c]]);
  limparCache_();
  atualizarResumo();
  return { ok: true, filial: nome, codigo: c };
}

function ativarFilial_(filial, ativa) {
  var f = acharFilial_(filial);
  aba_(ABAS.FILIAIS).getRange(f.linha, 2).setValue(ativa ? 'SIM' : 'NÃO');
  limparCache_();
  atualizarResumo();
  return { ok: true, filial: f.filial, ativa: !!ativa };
}

function novoCodigo_(filial) {
  var sh = aba_(ABAS.FILIAIS);
  var v = sh.getRange(2, 1, Math.max(sh.getLastRow() - 1, 1), 3).getValues();
  var usados = {};
  v.forEach(function (r) { if (String(r[2]).trim()) usados[String(r[2]).trim()] = 1; });
  for (var i = 0; i < v.length; i++) {
    if (String(v[i][0]).trim() === String(filial).trim()) {
      var c = gerarCodigo_(usados);
      sh.getRange(i + 2, 3).setNumberFormat('@').setValue(c);
      limparCache_();
      return { ok: true, filial: filial, codigo: c };
    }
  }
  throw new Error('Filial não encontrada');
}

function checarPin_(pin) {
  var c = lerConfig_();
  var esperado = String(c['Senha do administrador'] || '').trim();
  if (!esperado) throw new Error('Defina a "Senha do administrador" na aba Config');
  if (String(pin || '').trim() !== esperado) throw new Error('Senha incorreta');
}

/* ---------------- Preparar planilha ---------------- */
function setup() {
  limparCache_();
  var ss = planilha_();
  ss.setSpreadsheetTimeZone(TZ);
  cabecalho_(aba_(ABAS.VENDAS), CAB_VENDAS);
  cabecalho_(aba_(ABAS.MOV), CAB_MOV);
  cabecalho_(aba_(ABAS.PRODUTOS), ['Código', 'Produto', 'Autor', 'Preço 1 un. (R$)', 'Preço 2 un. (R$ por livro)', 'Preço 3+ un. (R$ por livro)', 'Ativo']);
  cabecalho_(aba_(ABAS.FILIAIS), ['Filial', 'Ativa', 'Código de acesso']);
  cabecalho_(aba_(ABAS.CONFIG), ['Configuração', 'Valor']);
  var p = aba_(ABAS.PRODUTOS);
  if (p.getLastRow() < 2) p.appendRow(['FPB', 'Fechado Para Balanço', 'Pr. Ricardo Carvalho', 69.90, 65.00, 60.00, 'SIM']);
  var c = aba_(ABAS.CONFIG);
  var cfg = lerConfig_();
  if (!('Senha do administrador' in cfg)) c.appendRow(['Senha do administrador', String(Math.floor(100000 + Math.random() * 900000))]);
  if (!('Chave do app' in cfg)) c.appendRow(['Chave do app', '']);
  if (!('Formas de pagamento' in cfg)) c.appendRow(['Formas de pagamento', 'Pix, Dinheiro, Cartão de débito, Cartão de crédito']);
  if (!('Alerta de estoque baixo (livros)' in cfg)) c.appendRow(['Alerta de estoque baixo (livros)', 5]);
  if (!(CONFIG_PARCELAS in cfg)) c.appendRow([CONFIG_PARCELAS, PARCELAS_PADRAO]);
  if (!(CONFIG_PRECO_FUNC in cfg)) c.appendRow([CONFIG_PRECO_FUNC, 60]);
  if (!(CONFIG_FILIAL_FUNC in cfg)) c.appendRow([CONFIG_FILIAL_FUNC, 'Matriz Barra da Tijuca']);
  garantirColunasVendas_();
  formatos_();
  gerarCodigosFaltantes();
  atualizarResumo();
}

function formatos_() {
  var v = aba_(ABAS.VENDAS);
  v.getRange('B2:B').setNumberFormat('dd/MM/yyyy HH:mm');
  v.getRange('C2:C').setNumberFormat('dd/MM/yyyy');
  v.getRange('I2:J').setNumberFormat('"R$" #,##0.00');
  v.getRange('L2:M').setNumberFormat('"R$" #,##0.00');
  var m = aba_(ABAS.MOV);
  m.getRange('B2:B').setNumberFormat('dd/MM/yyyy HH:mm');
  m.getRange('C2:C').setNumberFormat('dd/MM/yyyy');
  aba_(ABAS.PRODUTOS).getRange('D2:F').setNumberFormat('"R$" #,##0.00');
}

/** Monta as abas Resumo (por filial) e Diário (por dia x filial) com fórmulas que leem Vendas e Movimentos */
function atualizarResumo() {
  var ss = planilha_();
  var r = aba_(ABAS.RESUMO);
  r.clear();
  var pags = getConfigPublica_().pagamentos;
  var cab = ['Filial', 'Livros enviados', 'Livros devolvidos', 'Ajustes', 'Livros vendidos', 'Saldo na filial', 'Nº de vendas', 'Faturamento (R$)'].concat(pags.map(function (p) { return p + ' (R$)'; }));
  r.getRange(1, 1, 1, cab.length).setValues([cab]);
  var filiais = lerFiliais_();
  var linhas = filiais.map(function (f, i) {
    var n = i + 2;
    var row = ['=Filiais!A' + (ss.getSheetByName(ABAS.FILIAIS).createTextFinder(f).matchEntireCell(true).findNext().getRow()),
      '=SUMIFS(Movimentos!$H:$H,Movimentos!$E:$E,$A' + n + ',Movimentos!$D:$D,"ENVIO")',
      '=SUMIFS(Movimentos!$H:$H,Movimentos!$E:$E,$A' + n + ',Movimentos!$D:$D,"DEVOLUCAO")',
      '=SUMIFS(Movimentos!$H:$H,Movimentos!$E:$E,$A' + n + ',Movimentos!$D:$D,"AJUSTE_FILIAL")',
      '=SUMIFS(Vendas!$H:$H,Vendas!$D:$D,$A' + n + ',Vendas!$P:$P,"<>CANCELADA")',
      '=B' + n + '-C' + n + '+D' + n + '-E' + n,
      '=IFERROR(COUNTUNIQUE(FILTER(Vendas!$A:$A,Vendas!$D:$D=$A' + n + ',Vendas!$P:$P<>"CANCELADA")),0)',
      '=SUMIFS(Vendas!$J:$J,Vendas!$D:$D,$A' + n + ',Vendas!$P:$P,"<>CANCELADA")'];
    pags.forEach(function (p, j) {
      var col = colLetra_(9 + j);
      row.push('=SUMIFS(Vendas!$J:$J,Vendas!$D:$D,$A' + n + ',Vendas!$P:$P,"<>CANCELADA",Vendas!$K:$K,LEFT(' + col + '$1,LEN(' + col + '$1)-5))');
    });
    return row;
  });
  if (linhas.length) r.getRange(2, 1, linhas.length, cab.length).setFormulas(linhas);
  var t = linhas.length + 2;
  var tot = ['TOTAL'];
  for (var c = 2; c <= cab.length; c++) tot.push('=SUM(' + colLetra_(c) + '2:' + colLetra_(c) + (t - 1) + ')');
  r.getRange(t, 1, 1, cab.length).setValues([tot]).setFontWeight('bold');
  r.getRange(t + 2, 1, 2, 2).setValues([
    ['Estoque central (livros)', '=SUMIFS(Movimentos!$H:$H,Movimentos!$D:$D,"ENTRADA")+SUMIFS(Movimentos!$H:$H,Movimentos!$D:$D,"AJUSTE_CENTRAL")-SUMIFS(Movimentos!$H:$H,Movimentos!$D:$D,"ENVIO")+SUMIFS(Movimentos!$H:$H,Movimentos!$D:$D,"DEVOLUCAO")'],
    ['Livros nas filiais', '=F' + t]
  ]);
  r.getRange(t + 2, 1, 2, 1).setFontWeight('bold');
  r.getRange(2, 8, Math.max(t - 1, 1), cab.length - 7).setNumberFormat('"R$" #,##0.00');
  estilo_(r, cab.length);

  var d = aba_(ABAS.DIARIO);
  d.clear();
  d.getRange('A1').setValue('Faturamento por dia e filial (vendas canceladas não entram)').setFontWeight('bold');
  d.getRange('A3').setFormula("=IFERROR(QUERY(Vendas!A:P,\"select C, sum(J) where P <> 'CANCELADA' and C is not null group by C pivot D order by C desc label C 'Data'\",1),\"Sem vendas ainda\")");
  d.getRange('B4:Z').setNumberFormat('"R$" #,##0.00');
  d.getRange('A4:A').setNumberFormat('dd/MM/yyyy');
}

/* ---------------- Memória e cache ---------------- */
/** Memória de um único pedido: cada aba é lida no máximo uma vez */
var MEMO_ = {};
function memo_(k, fn) { if (!(k in MEMO_)) MEMO_[k] = fn(); return MEMO_[k]; }
function esquecer_(k) { delete MEMO_[k]; }

/**
 * Cache compartilhado (3 minutos) para configurações, produtos e filiais.
 * Alterações feitas pelo Admin limpam o cache na hora; edições feitas direto na planilha
 * aparecem em até 3 minutos.
 */
var CACHE_SEG = 180;
var CHAVES_CACHE = ['config', 'produtos', 'filiais'];
function emCache_(k, fn) {
  return memo_('c_' + k, function () {
    var c = CacheService.getScriptCache();
    var v = c.get('pdv_' + k);
    if (v) { try { return JSON.parse(v); } catch (e) {} }
    var r = fn();
    try { c.put('pdv_' + k, JSON.stringify(r), CACHE_SEG); } catch (e) {}
    return r;
  });
}
function limparCache_() {
  try { CacheService.getScriptCache().removeAll(CHAVES_CACHE.map(function (k) { return 'pdv_' + k; })); } catch (e) {}
  CHAVES_CACHE.forEach(function (k) { esquecer_('c_' + k); });
}

/* ---------------- Utilitários ---------------- */
function aba_(nome) {
  var ss = planilha_();
  return ss.getSheetByName(nome) || ss.insertSheet(nome);
}
function cabecalho_(sh, cab) {
  if (sh.getLastRow() === 0 || String(sh.getRange(1, 1).getValue()) === '') {
    sh.getRange(1, 1, 1, cab.length).setValues([cab]);
  }
  estilo_(sh, cab.length);
}
function estilo_(sh, n) {
  sh.getRange(1, 1, 1, n).setFontWeight('bold').setBackground('#111111').setFontColor('#ffffff');
  sh.setFrozenRows(1);
}
function colLetra_(n) {
  var s = '';
  while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
function fmt_(d, f) {
  if (!d) return '';
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) d = new Date(d + 'T15:00:00Z'); // meio-dia em Brasília
  if (Object.prototype.toString.call(d) !== '[object Date]') { d = new Date(d); if (isNaN(d)) return ''; }
  return Utilities.formatDate(d, TZ, f);
}
function agora_() { return Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy HH:mm:ss'); }
function arred_(n) { return Math.round(Number(n) * 100) / 100; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
