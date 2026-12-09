# Estoque disponível na guia Vendas — design

Data: 2026-12-09. Status: aprovado.

## Intenção

O vendedor precisa ver o que há disponível em congelado para oferecer ao cliente, e mandar essa lista
ao cliente. Hoje a planilha "Disponibilidade Congelado DD-MM.xlsb" chega por e-mail no Gmail da
equipe todo dia de manhã e ninguém a leva ao sistema. Queremos que ela chegue sozinha e apareça na
guia Vendas.

## Metas

- Bloco "Disponível hoje" na guia Vendas: data da planilha, busca por produto/código, colunas
  Produto, Disponibilidade (kg), Estoque Pronto (kg) e Carteira Alocada (kg).
- Botão "Copiar lista" que gera um texto simples (produto + kg disponíveis) para colar no e-mail ou
  WhatsApp do cliente.
- Chegada automática: Apps Script na conta Gmail da equipe envia o anexo ao sistema.
- Envio manual da planilha (reserva, para quando o e-mail atrasar ou o script falhar).

## Não metas / anti-metas

- Não ler a caixa de e-mail a partir do servidor (sem Google Cloud, sem senha de e-mail no Railway).
- Não usar a aba FAIXA DE IDADE nem as tabelas `din ...` agora.
- Não baixar o estoque na hora de salvar uma venda nem bloquear venda sem estoque: é só consulta.
- Anti-meta: mostrar estoque velho como se fosse de hoje. A tela sempre mostra a data da planilha e
  avisa quando ela não é de hoje.

## Restrições

- O arquivo é `.xlsb` (~14 MB, a maior parte são tabelas dinâmicas de apoio). A biblioteca `xlsx` já
  usada no projeto lê `.xlsb`; ler só a aba `DISPONIBILIDADE GERAL`.
- A conta de e-mail e o Drive não podem ter segredo no GitHub: o `CONFIG` do script é preenchido no
  próprio Apps Script, como em `scripts/apps-script/instrucoes-gmail.gs`.
- Banco principal é o Railway; o servidor não enxerga o S:.

## Abordagens consideradas

- **A) Apps Script envia o anexo ao sistema (escolhida).** Segue o padrão do `instrucoes-gmail.gs` e
  da sincronia: um token próprio, sem segredo de e-mail no servidor. Custo: atraso de alguns minutos.
- B) Servidor lê o Gmail pela API do Google: exige Google Cloud e dá ao servidor leitura da caixa toda.
- C) Servidor lê o Gmail por IMAP com senha de aplicativo: a senha também abre a caixa toda.

## Como funciona

1. `scripts/apps-script/estoque-gmail.gs` (novo): a cada 10 min procura e-mails dos últimos dias com
   anexo `Disponibilidade Congelado*.xlsb` ainda sem o rótulo `HAJAN/estoque-enviado`, envia o anexo
   por POST ao sistema e, se a resposta for OK, marca a conversa com o rótulo. Só lê; não apaga,
   não move, não responde.
2. `POST /api/estoque/planilha`: protegido pelo cabeçalho `x-token-estoque` igual à variável
   `FRIBOI_TOKEN_ESTOQUE` (32+ caracteres; sem a variável responde 404, como a sincronia). Corpo é o
   arquivo (limite 64 MB). O servidor lê a aba `DISPONIBILIDADE GERAL`, extrai a data de "Data da
   Disponibilidade" e as linhas de produto (da linha de cabeçalho "Produto Código" até "Total Geral"),
   e grava no banco numa tabela `estoque_disponivel` (data, código, descrição, disponibilidade, estoque
   pronto, carteira alocada, reprocesso, produção prevista, recebido_em). Planilha mais antiga que a
   já guardada não substitui a mais nova. Planilha ilegível devolve erro claro e não apaga o estoque
   anterior.
3. `POST /api/estoque/manual`: mesma leitura, mas com o login da equipe (Vendas, Admin, TI), para a
   reserva manual na própria tela.
4. `GET /api/estoque`: devolve a planilha mais recente (e a data) para quem já pode abrir Vendas.
5. Tela: bloco no topo da guia Vendas, recolhível, com busca, aviso "planilha de DD/MM" (em
   destaque quando não é de hoje), botão Copiar lista e botão "Enviar planilha" (manual).
6. Registro de atividade (PR #78): o envio da planilha entra no registro, como "estoque (script do
   Gmail)", e um token errado aparece como "estoque (token inválido)", sem gravar o conteúdo.

## Decisões minhas (para você conferir)

- Token separado (`FRIBOI_TOKEN_ESTOQUE`), em vez de reaproveitar o da sincronia, porque ele fica
  guardado no Google.
- Guardo as planilhas dos últimos 7 dias, mas a tela mostra só a mais recente.
- Colunas da tela: Produto, Disponibilidade, Estoque Pronto, Carteira Alocada; "Copiar lista" leva só
  produto e disponibilidade, e só itens com disponibilidade maior que zero.
- Teste de verdade com a planilha de 09-12 (`tests/`), usando um recorte pequeno dela.

## Respondido

- Remetente do e-mail diário: `liberato@friboi.com.br` (o assunto não foi informado: o script filtra
  por remetente + anexo `Disponibilidade Congelado*.xlsb`).
- Unidade: o usuário não respondeu; vale a premissa de **só AFT**, como na aba geral do arquivo.
  Outras unidades ficam para uma próxima rodada.

Status: aprovado em 2026-12-09.

## Deixado ao construtor

Nomes de arquivos e funções, textos exatos da tela, estilo visual do bloco (seguir `vendas.css`),
documentação de instalação em `docs/estoque-gmail.md`.
