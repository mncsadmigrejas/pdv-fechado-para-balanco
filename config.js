/* Configuração do PDV — "Fechado Para Balanço"
 * API_URL: endereço do App da Web do Google Apps Script (termina em /exec)
 * CHAVE:   o mesmo valor da linha "Chave do app" na aba Config da planilha
 * Os dados abaixo são usados enquanto o app ainda não falou com a planilha
 * (ou se estiver sem internet). A planilha é sempre a fonte oficial.
 */
window.PDV_CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycbyOPftrMlnhMDIFrOtgt3qi9-GQY2sxo0R0Ci9MboOK1UoZIpokkiNADq6uRQePcPmh/exec',
  CHAVE: 'fpb-dd0cd8948cd6',
  PLANILHA_URL: 'https://docs.google.com/spreadsheets/d/14vWM0spxepOWrlor-Ov2B1Yh6g4dwXjNwc4fNtqpZ2Q/edit',
  padrao: {
    produtos: [
      { codigo: 'FPB', nome: 'Fechado Para Balanço', autor: 'Pr. Ricardo Carvalho', preco1: 69.90, preco2: 65.00, preco3: 60.00, ativo: true }
    ],
    pagamentos: ['Pix', 'Dinheiro', 'Cartão de débito', 'Cartão de crédito'],
    filiais: [
      'Matriz Barra da Tijuca', 'Anchieta/Nilópolis', 'Angra', 'Bangu', 'Brasília', 'Campo Grande Park',
      'Campo Grande West', 'Duque de Caxias', 'Ilha do Governador', 'Méier', 'Niterói', 'Nova Iguaçu',
      'Pedra de Guaratiba', 'Santa Cruz', 'São João de Meriti', 'Sítio Mananciais', 'Taquara', 'Tijuca',
      'Vargem Pequena', 'Vila da Penha', 'Vila Valqueire'
    ],
    alertaEstoque: 5,
    parcelamento: '100:2, 150:3, 200:4, 500:6'
  }
};
