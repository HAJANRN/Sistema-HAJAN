# Montar mensagem de estoque para o cliente (WhatsApp) — design

Data: 2026-12-09. Status: aguardando aprovação (revisado com a tabela de preços da semana).

## Intenção

O vendedor oferece ao cliente, por WhatsApp, o que está disponível: **produto, unidades e preço**; o
cliente decide se quer. Hoje a guia Vendas mostra uma unidade por vez e o "Copiar lista" gera um texto
cru. Queremos escolher **vários produtos e várias unidades de uma vez** e sair com a mensagem pronta,
com tela moderna.

## Metas

- Painel "Montar mensagem" na guia Vendas, no layout escolhido (opção A): montar à esquerda, **Mensagem**
  ao vivo à direita; no celular a mensagem fica embaixo.
- Por produto: buscar o produto, marcar as unidades que o têm disponível; o **preço vem da tabela
  da semana** pelo código do produto e pode ser alterado (R$/kg). Vários produtos na mesma mensagem.
- Botão "Copiar para WhatsApp" com confirmação visível.
- Mensagem com negrito do WhatsApp (`*assim*`), no formato:

```
*Disponível para você — 10/12*

*COSTELA DO TRASEIRO BOV CONG*
• AFT · CPG
• R$ 24,90/kg
```

## Não metas / anti-metas

- Sem quantidade na mensagem: só informa que tem disponível. Preço único por produto (não por unidade).
- Não envia WhatsApp sozinho nem gera imagem/PDF.
- O **Preço Régua** nunca entra na mensagem: aparece só como dica para o vendedor.
- Anti-meta: oferecer ao cliente unidade sem estoque. Só aparecem unidades com disponibilidade > 0 para
  a data e o tipo escolhidos.

## Tabela de preços da semana

Arquivo `TABELA DD a DD.MM.xlsx` ("TABELA DE PREÇOS - ATACADO RN/PB"), aba `NE`: linha 2 traz a
vigência (`Vigencia: 03 a 07/11`, sem ano), a linha de títulos tem `PRODUTO CÓDIGO | PRODUTO | LINHA |
PREÇO COMERCIAL | PREÇO RÉGUA | VAR SEM ANT` e depois um produto por linha (369 produtos, 192
congelados). O código é o mesmo do estoque (370918 = 29,50; 121 = 31,00; 396 = 34,00; 151 = 13,00).

- Chega por **e-mail no Gmail da equipe**, toda semana. Um script do Apps Script (novo arquivo
  `scripts/apps-script/precos-gmail.gs`, com `CONFIG_PRECOS` próprio, rótulo `HAJAN/precos-enviado`)
  envia o anexo `TABELA*.xlsx` a `POST /api/estoque/precos`, com o mesmo token do estoque.
- O sistema guarda só a tabela mais recente (código → preço comercial, régua, vigência, recebida em).
- Há também "Enviar tabela" manual no painel, como reserva.
- Preço preenchido = **Preço Comercial**; régua como dica ("mín. 30,00"). Sem preço na tabela: o
  vendedor digita. Se a vigência já passou, a tela avisa "tabela de 03 a 07/11, pode estar
  desatualizada" (o ano da vigência é deduzido da data de recebimento).
- Remetente e assunto do e-mail da tabela: o usuário preenche em `CONFIG_PRECOS` no Apps Script.

## Decisões minhas (para você conferir)

- Data e Tipo (congelado/resfriado) vêm dos seletores que já existem no bloco de estoque; a data aparece
  no cabeçalho da mensagem.
- Preço em branco: o produto entra na mensagem sem a linha de preço (e a tela avisa).
- Atalho "todas" marca todas as unidades que têm o produto.
- Nada é guardado entre visitas (a mensagem é montada na hora). Se pedirem, guardar o último preço por
  produto fica para depois.
- A rota `GET /api/estoque/disponivel` devolve também `preco`, `regua` e a `vigencia` da tabela.
- Painel como segunda aba do bloco de estoque ("Consultar" | "Montar mensagem"), sem criar guia nova.

## Constraints

- Usa o que já existe: tabela `estoque_linhas`, rotas de `server/estoqueRoutes.js`, visual de
  `src/vendas.css`. Sem biblioteca nova.
- Nova rota de consulta `GET /api/estoque/disponivel?data=&temperatura=` (login): devolve, para a
  planilha mais recente, os produtos com as unidades que têm disponibilidade > 0
  (`{ data, temperatura, produtos: [{ codigo, descricao, unidades: string[] }] }`). A busca e a
  seleção ficam no navegador.
- Texto da mensagem gerado por função pura testável: `montarMensagem(itens, data)`.
- Acessível por teclado, com rótulos nos campos; responsivo (desktop em duas colunas, celular em uma).

## Abordagens consideradas

- **A) Montar à esquerda + mensagem ao vivo à direita (escolhida).** Você vê o que o cliente vai receber
  enquanto monta.
- B) Cartões por produto e barra fixa embaixo: bom no celular, mas só mostra a mensagem sob demanda.
- C) Grade produtos × unidades: mostra tudo de uma vez, mas é apertada no celular.

## Deixado ao construtor

Textos exatos de botões e avisos, microanimações, estilo fino dos chips e do cartão (seguir os tokens de
`vendas.css`, com cuidado de design moderno), testes de interface.
