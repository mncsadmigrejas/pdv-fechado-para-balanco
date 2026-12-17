# PDV · Fechado Para Balanço

Dois apps web (funcionam no celular e no computador, e podem ser instalados na tela inicial):

- **index.html** – PDV das filiais: escolhe a filial, digita o nome, registra a venda e a forma de pagamento. Preço da promoção é automático (1 un. R$ 69,90 · 2 un. R$ 65,00 cada · 3+ un. R$ 60,00 cada). Funciona sem internet: as vendas ficam guardadas e sobem sozinhas quando a conexão volta.
- **admin.html** – Administração: entrada de estoque, envio de livros para cada filial, devoluções, ajustes, saldo por filial e vendas por filial e forma de pagamento. Protegido pela senha da aba Config.

O banco de dados é a planilha Google (abas Vendas, Movimentos, Produtos, Filiais, Config, Resumo, Diário).
O servidor é o arquivo `servidor/Code.gs` (Google Apps Script ligado à planilha).

## Instalar o servidor (uma vez)
1. Abra a planilha > Extensões > Apps Script.
2. Apague o conteúdo e cole todo o `servidor/Code.gs`. Salve.
3. Selecione a função `setup` e clique em Executar (autorize com a conta dona da planilha).
4. Implantar > Nova implantação > tipo **App da Web** · Executar como: **Eu** · Quem pode acessar: **Qualquer pessoa**.
5. Copie o endereço que termina em `/exec` e coloque em `API_URL` no `config.js`.

## Mudanças do dia a dia (direto na planilha)
- Preços: aba **Produtos**. Novo livro: nova linha (Ativo = SIM).
- Filiais: aba **Filiais** (Ativa = NÃO esconde da lista; coluna Código de acesso = senha da filial no PDV). Filial nova: menu PDV > Gerar códigos das filiais novas. Depois use o menu PDV > Atualizar abas Resumo e Diário.
- Formas de pagamento, senha do admin e alerta de estoque: aba **Config**.
