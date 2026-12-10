# Cargas sugeridas — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O PDF "PEDIDOS HAJAN" que chega por e-mail vira, em Cargas → Sugestões, cargas possíveis com o estoque das unidades e a lista do que falta.

**Architecture:** O Apps Script do estoque passa a enviar também o PDF a uma rota com token. O servidor lê o PDF, guarda só os pedidos mais novos e, a cada consulta, uma função pura cruza pedidos com as linhas de estoque já gravadas. A tela só mostra e copia.

**Tech Stack:** Node (`node:sqlite`, express), `pdf-parse` 2 (`new PDFParse({data}).getText()` → `{pages:[{text}]}`), React/TypeScript, Apps Script, `node --test tests/*.test.ts`.

**Spec:** `docs/superpowers/specs/2026-12-10-cargas-sugeridas-design.md`

## Global Constraints

- Branch `feat/cargas-sugeridas` (worktree `osso-wt`), a partir de `origin/acompanhamento`. Para testar, criar a junção `node_modules` a partir de `..\cargas-visoes\node_modules` e removê-la no fim.
- Caminhão 16.000 kg, carreta 28.000 kg. Carga = uma unidade, uma temperatura, uma região, uma data de embarque.
- Regiões: Grande Natal (NATAL, PARNAMIRIM, MACAIBA, EXTREMOZ), MOSSORO, PATOS; qualquer outra cidade é uma região própria.
- Não cria nem altera pedido. Não guarda o PDF, CNPJ, telefone ou endereço.
- Token e remetente só no `CONFIG` dentro do Apps Script. Nenhum PDF, nome de cliente ou token reais no repositório: dados de teste inventados.
- Textos da tela em português.

## Review Focus

- Pedido que ocupa duas páginas: os itens da segunda página entram no mesmo pedido (Task 1).
- Pedido com mais de uma linha de carga (datas diferentes): vai para "conferir", não para carga (Task 1).
- O mesmo quilo usado em duas datas: o consumo da data anterior desconta também da posterior (Task 2).
- Disponibilidade negativa na planilha: conta como zero (Task 2).
- PDF que não é o de pedidos (por exemplo uma instrução JBS) com o nome certo: 400 e os pedidos atuais continuam (Task 3).

---

### Task 1: Leitura do PDF de pedidos

**Files:**
- Create: `server/parsers/pedidosErp.js`
- Test: `tests/pedidosErp.test.ts`

**Interfaces:**
- Produces:
  - `lerPaginasPedidos(paginas: string[]): { impressoEm: string, pedidos: Pedido[] }` — `impressoEm` no formato `AAAA-MM-DDTHH:MM:SS`
  - `lerPdfPedidos(arquivo: Buffer): Promise<ReturnType<typeof lerPaginasPedidos>>` — erro com `status: 400`
  - `Pedido = { numero: string, cliente: string, cidade: string, embarque: string, entrega: string, filial: string, situacao: 'mtz'|'sem-filial'|'alocado', itens: {codigo: string, descricao: string, kg: number}[], kg: number, conferir: string|null }` — datas ISO

Formato de uma página, como o `pdf-parse` entrega (usar nos testes com dados inventados; `\t` é tabulação):

```
Pedido Comercial - Nº 11111111 - MTZ
...
Complemento:\tRUA TESTE 1
NATAL \tRN
...
Cliente (Razão Social): CLIENTE TESTE LTDA
01 14/12/2026 10/12/2026 Não
...
01 815 MAMINHA DA ALCATRA BOVINO CONGELADO \t10.000,000 KG \t45,00000 \t...
02 383912 PEITO E COSTELA DO DIANTEIRO (COM OSSO)750,000 KG \t24,75000 \t...
PESOS ESTIMADOS - Líquido: 10.750,000
...
Motivo Cancelamento \t...\tInst. Filial Ped. Filial Emp. Filial
28 - MTZ
09/12/2026 08:38:47
```

Quando há complemento extra, a cidade e a UF vêm em linhas separadas (`PATOS` / `GALPAO01` / `PB`). Pedido alocado traz depois de "Emp. Filial" os números de instrução e a filial (`180 - MZL`); sem filial traz `-`.

- [ ] **Step 1: Write the failing tests**
  - `le_pedido_mtz`: da página acima sai `numero '11111111'`, `cliente 'CLIENTE TESTE LTDA'`, `cidade 'NATAL'`, `embarque '2026-12-10'`, `entrega '2026-12-14'`, `situacao 'mtz'`, itens `[815: 10000, 383912: 750]`, `kg 10750`, `conferir null`; `impressoEm '2026-12-09T08:38:47'`.
  - `cidade_em_linha_separada` → `'PATOS'`.
  - `filial_alocada_e_sem_filial` → `situacao 'alocado'` com `filial 'MZL'`; `situacao 'sem-filial'`.
  - `pedido_em_duas_paginas`: duas páginas com o mesmo número → um pedido com os itens das duas.
  - `duas_linhas_de_carga` e `soma_diferente_do_liquido` → `conferir` preenchido.
  - `nao_e_pdf_de_pedidos`: `lerPaginasPedidos(['texto qualquer'])` lança erro com `status 400`.
- [ ] **Step 2:** `node --test tests/pedidosErp.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3: Implement** em `server/parsers/pedidosErp.js`. Agrupar páginas pelo número antes de ler. Item: `^\d\d (\d+)\s*(.*?)\s*(\d{1,3}(?:\.\d{3})*,\d{3}) KG`. Seguir o uso de `PDFParse` de `server/parsers/orderPdf.js` (com `destroy` no `finally`).
- [ ] **Step 4:** testes passam. Rodar `lerPdfPedidos` no PDF real de 09.12 por um script no scratchpad: 111 pedidos/páginas lidos, 41 com `situacao 'mtz'`, somando 295.470 kg, nenhum `conferir` entre eles.
- [ ] **Step 5:** Commit `feat: leitor do PDF de pedidos HAJAN`.

### Task 2: Montagem das cargas

**Files:**
- Create: `server/cargasSugeridas.js`
- Test: `tests/cargasSugeridas.test.ts`

**Interfaces:**
- Consumes: `Pedido` (Task 1).
- Produces: `sugerirCargas({ pedidos: Pedido[], linhas: Linha[] }): { cargas: Carga[], faltas: Falta[], semFilial: Pedido[], conferir: Pedido[] }`
  - `Linha = { data, unidade, temperatura: 'CONGELADO'|'RESFRIADO', codigo, disponibilidade }`
  - `Carga = { embarque, regiao, unidade, temperatura, capacidade: 16000|28000, kg, fecha: boolean, previsao: boolean, outraUnidade: boolean, itens: { numero, cliente, codigo, descricao, kg }[] }`
  - `Falta = { embarque, numero, cliente, codigo, descricao, kg }`

Algoritmo:
1. Só pedidos `mtz` sem `conferir`. Temperatura do item: `RESFRIADO` se a descrição tem "RESFRIAD", senão `CONGELADO`.
2. Grupos por (embarque, região, temperatura), em ordem de embarque.
3. Estoque de um item = disponibilidade na maior data da planilha que não passa do embarque (se todas passam, a menor), menos o já usado por (unidade, temperatura, código) em qualquer data; negativo vale zero. `previsao` quando o embarque é posterior à última data.
4. Repetir no grupo: capacidade = 28.000 se o que falta ≥ 28.000, senão 16.000; escolher a unidade que atende mais quilos até a capacidade. Unidades que aparecem como `filial` em algum pedido do PDF são tentadas primeiro; as outras só depois (`outraUnidade: true`).
5. Carga com menos de 1.000 kg só existe se levar tudo o que falta no grupo (evita carga picada). O que sobrar vira `faltas`.

- [ ] **Step 1: Write the failing tests**
  - `fecha_caminhao`: 16.000 kg pedidos, DMT com 28.000 → 1 carga `kg 16000, fecha true, capacidade 16000`, sem faltas.
  - `nao_promete_o_mesmo_quilo_duas_vezes`: dois pedidos de 8.000, embarques 10/12 e 11/12, unidade com 10.000 nas duas datas → 8.000 + 2.000 e falta 6.000.
  - `divide_pedido_entre_unidades`: 28.000 de fígado, SEN 12.700 e PDP 5.300 → duas cargas e falta 10.000.
  - `nao_mistura_temperatura_nem_regiao`.
  - `data_alem_da_planilha_vira_previsao`.
  - `unidade_hajan_primeiro`: unidade de outro pedido alocado com 3.000 e outra com 9.000, pedido de 10.000 → primeiro a conhecida (3.000), depois a outra com `outraUnidade true`.
  - `negativo_vale_zero`.
  - `nao_cria_carga_picada`: pedido de 5.000, unidade com 300 → nenhuma carga, falta 5.000.
  - `sem_estoque_nenhum_tudo_vira_falta` (`linhas: []`).
- [ ] **Step 2:** `node --test tests/cargasSugeridas.test.ts` → FAIL.
- [ ] **Step 3: Implement** `sugerirCargas`, função pura, sem alterar os objetos recebidos.
- [ ] **Step 4:** testes passam.
- [ ] **Step 5:** Commit `feat: sugestão de cargas a partir dos pedidos em MTZ`.

### Task 3: Banco, rotas, acesso e registro

**Files:**
- Create: `server/pedidosMtzBanco.js`, `server/pedidosMtzRoutes.js`
- Modify: `server/estoqueBanco.js`, `server/index.js` (junto das rotas de estoque, antes e depois do login), `server/equipes.js` (`AREAS_COMUNS`), `server/registroRoutes.js:29`
- Test: `tests/pedidosMtzRoutes.test.ts`, `tests/equipes.test.ts`

**Interfaces:**
- Consumes: `lerPdfPedidos`, `sugerirCargas`.
- Produces:
  - `linhasDaPlanilha(db): { planilha, recebidoEm, linhas: Linha[] } | null` em `estoqueBanco.js`
  - `prepararPedidosMtz(db)`, `salvarPedidosMtz(db, { impressoEm, pedidos }, recebidoEm): { salvo, motivo?: 'mais-antigo' }`, `pedidosMtzAtuais(db): { impressoEm, recebidoEm, pedidos } | null` (tabela de uma linha com os pedidos em JSON)
  - `POST /api/pedidos-mtz/pdf` (cabeçalho `x-token-estoque`; 404 sem a variável, 401 token errado; até 20 MB) e `POST /api/pedidos-mtz/manual` (login) → `{ ok, impressoEm, mtz: number, salvo }`
  - `GET /api/pedidos-mtz/sugestoes` → `{ pedidos: {impressoEm, recebidoEm} | null, estoque: {planilha, recebidoEm} | null, cargas, faltas, semFilial, conferir }` (listas vazias se faltar um dos dois)

- [ ] **Step 1: Write the failing tests** (mesma montagem de `tests/estoqueRoutes.test.ts`; o leitor de PDF entra por parâmetro `ler` para não precisar de PDF real): token ausente 404 / errado 401 / certo 200; PDF mais antigo não substitui; PDF inválido responde 400 e mantém os atuais; `GET sugestoes` sem estoque devolve `estoque: null`; vendas e logística têm acesso a `/pedidos-mtz`; o registro grava `pedidos (script do Gmail)` e `pedidos (token inválido)`.
- [ ] **Step 2:** `node --test tests/pedidosMtzRoutes.test.ts tests/equipes.test.ts` → FAIL.
- [ ] **Step 3: Implement**, no padrão de `server/estoqueRoutes.js` (comparação de token em tempo constante, `express.raw`).
- [ ] **Step 4:** testes passam.
- [ ] **Step 5:** Commit `feat: rotas das cargas sugeridas`.

### Task 4: Script do Gmail

**Files:**
- Modify: `scripts/apps-script/estoque-gmail.gs`, `docs/estoque-gmail.md`
- Test: `tests/estoqueGmail.test.ts`

**Interfaces:**
- Consumes: `POST /api/pedidos-mtz/pdf`.
- Produces: `CONFIG.REMETENTE_PEDIDOS: ''`; rótulo `HAJAN/pedidos-enviado`; anexo `/^PEDIDOS HAJAN.*\.pdf$/i`; URL = `CONFIG.URL.replace('/api/estoque/planilha', '/api/pedidos-mtz/pdf')`. O gatilho continua chamando `enviarEstoque()`, então basta colar o código novo, sem reinstalar.

- [ ] **Step 1: Write the failing tests**: envia o PDF mais novo ao endereço derivado com o token; ignora remetente diferente; sem `REMETENTE_PEDIDOS` não busca PDF; recusa (500) não marca; falha na planilha não impede o PDF e vice-versa; os testes atuais continuam passando.
- [ ] **Step 2:** `node --test tests/estoqueGmail.test.ts` → FAIL nos novos.
- [ ] **Step 3: Implement**: `enviarEstoque()` chama `enviarPlanilha_()` e `enviarPedidos_()`, cada uma em `try`, e relança o primeiro erro no fim. Documentar a parte nova em `docs/estoque-gmail.md`.
- [ ] **Step 4:** testes passam.
- [ ] **Step 5:** Commit `feat: script do Gmail também envia o PDF de pedidos`.

### Task 5: Tela Cargas → Sugestões

**Files:**
- Create: `src/screens/cargas/CargasSugeridas.tsx`, `src/cargas/textoSugestao.ts`, `src/cargas-sugeridas.css`
- Modify: `src/App.tsx` (`VISOES_CARGAS` ganha `{ id: 'sugestoes', rotulo: 'Sugestões' }`), `ATUALIZACOES.md`
- Test: `tests/textoSugestao.test.ts`

**Interfaces:**
- Consumes: `GET /api/pedidos-mtz/sugestoes`, `POST /api/pedidos-mtz/manual`.
- Produces: `textoDaCarga(carga: Carga): string`

Tela: cabeçalho com a hora de impressão dos pedidos e a data do estoque; grupos por embarque; cada carga com selo "Fecha caminhão" / "Fecha carreta" / "Incompleta, faltam X t", "previsão" e "outra unidade" quando for o caso, itens por cliente e botão **Copiar**; depois Faltas, Sem filial e Conferir; botão **Enviar PDF**. Sem pedidos ou sem estoque, dizer qual falta e como enviar. Erro de carga visível. Buscar de novo ao abrir a visão. Largura de celular sem rolagem lateral.

- [ ] **Step 1: Write the failing test**: `textoDaCarga` de uma carga DMT resfriado de 16.000 kg contém `DMT`, `10/12`, o cliente, o código, `16.000 kg` e, se `previsao`, a palavra `previsão`.
- [ ] **Step 2:** `node --test tests/textoSugestao.test.ts` → FAIL.
- [ ] **Step 3: Implement** a função e a tela.
- [ ] **Step 4:** `node --test tests/*.test.ts`, `npx tsc --noEmit`, `npm run build` passam; conferir no navegador (1366 e 390 px) com banco de teste local e dados inventados.
- [ ] **Step 5:** Commit `feat: sugestões de carga na guia Cargas`.
