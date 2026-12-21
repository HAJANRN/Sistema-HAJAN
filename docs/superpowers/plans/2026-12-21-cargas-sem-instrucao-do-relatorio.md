# Cards sem instrução vindos do relatório de faturamento — Plano

> **For agentic workers:** execute com superpowers:executing-plans, tarefa a tarefa.

**Goal:** instruções filial do relatório de faturamento sem pedido nem carteira viram cards em "Notas sem pedido" (marcados "sem instrução fechada"), avisam no sino e podem ser cortadas por cliente.
**Architecture:** o leitor do relatório passa a levar o Código Instrução; a cada importação grava `instrucoes_do_relatorio`; `notasCaixariaSemPedido()` junta as cargas da carteira com as do relatório; o aviso do sino que já existe (`avisarNotasSemPedido`) cobre as novas; corte por cliente em `clientes_ignorados`.
**Tech Stack:** Node `node:sqlite`, Express, React/TS, `xlsx`.
**Spec:** docs/superpowers/specs/2026-12-21-cargas-sem-instrucao-do-relatorio-design.md

## Global Constraints
- Só Administração/TI veem o painel e ignoram clientes (como `/api/notas/sem-pedido/caixaria`).
- Não mexe em `emissor_instrucoes_jbs`. Grupo do relatório só vale com venda (`billing.hasSales`) e sem "DEVOLU" no Nome Instrução. Data de faturamento ≥ `INICIO_DO_PAINEL` (2026-12-01). Sem textos explicativos longos na tela.
- `clientes_ignorados` semeada **uma vez** (na criação da tabela) com KAENNE ALIMENTOS e ARAUJOFRIOS; comparação por nome normalizado (sem acento, maiúsculas, só letras e dígitos); "KAENNE" ignora qualquer cliente que comece com o nome ignorado.

## Review Focus
- Instrução que já é de um pedido (ou da carteira) nunca vira card; cliente ignorado não gera card nem aviso.
- Reler o mesmo arquivo não duplica nem reavisa; some do painel quando o pedido nasce.
- Sem NF no Drive, o card usa peso/valor do relatório (casos 323801, 217470).
- Reativar cliente traz os cards de volta.

---

### Task 1: Leitor do relatório leva o Código Instrução
**Files:** Modify `server/parsers/faturamento.js`; Test `tests/faturamentoInstrucao.test.ts`.
**Produces:** cada `group.billing.instructionNumber: string | null` (coluna "Código Instrução").
- [ ] **Step 1 (RED):** teste que grava um xlsx temporário (`os.tmpdir()`) com cabeçalho `Pedido, Nome Instrução, Código Instrução, Código Instrução Filial, Peso Embarcado, Total, Data do Faturamento, Nome do Terceiro, Cidade, Número Documento, Série Documento, Tipo de Faturamento, Empresa de Entrega, Situação do Pedido` e uma venda; espera `groups[0].billing.instructionNumber === '26560750'`, `instructionCode === '931252'`, `company === 'BAR'`; e sem a coluna o campo é `null`.
- [ ] **Step 2:** rodar `node --test tests/faturamentoInstrucao.test.ts` → falha.
- [ ] **Step 3:** `HEADERS.codigoInstrucao = ['codigo instrucao']`; guardar no grupo e devolver em `finalize`.
- [ ] **Step 4:** rodar o teste e os testes de faturamento (`faturamentoPasta`, `dadosFaturamento`) → passam.
- [ ] **Step 5:** commit `feat: leitor do faturamento leva o código da instrução`.

### Task 2: Núcleo `server/instrucoesDoRelatorio.js`
**Files:** Create `server/instrucoesDoRelatorio.js`; Test `tests/instrucoesDoRelatorio.test.ts`.
**Produces:**
- `prepararInstrucoesDoRelatorio(db)` cria `instrucoes_do_relatorio(inst_filial PK, instrucao, unidade, cliente, cidade, pedidos, nfs, kg, valor, faturado_em, visto_em)` e `clientes_ignorados(nome PK, em)`, semeando os dois clientes só se a tabela acabou de ser criada.
- `guardarInstrucoesDoRelatorio(db, grupos, agora?)` upsert por Inst. Filial dos grupos válidos.
- `cargasDoRelatorio(db, { instrucoesDePedidos: Iterable<string>, filiaisDaCarteira: Iterable<string>, notasDoDrive: object[] })` → cargas no formato de `cargasDeCaixaria` + `semInstrucaoFechada: true`.
- `ignorarCliente(db, nome)`, `reativarCliente(db, nome)`, `clientesIgnorados(db) → string[]`.
- [ ] **Step 1 (RED):** testes com banco em memória: guarda só grupo com venda e sem "DEVOLU"; segunda leitura atualiza sem duplicar; carga criada com `instrucao` = Código Instrução, `filiais[0] = {instFilial, unidade}`, `semInstrucaoFechada`; filial de pedido ou da carteira não vira carga; data antes de 2026-12-01 não vira; cliente KAENNE (semeado) e prefixo "KAENNE ALIMENTOS LTDA" ficam de fora; `reativarCliente` traz de volta; sem nota no Drive usa kg/valor/NF do relatório; com nota no Drive usa as notas do Drive; `prepararInstrucoesDoRelatorio` duas vezes não resemeia cliente reativado.
- [ ] **Step 2:** rodar → falha.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** rodar → passa.
- [ ] **Step 5:** commit `feat: instruções do relatório de faturamento e corte por cliente`.

### Task 3: Ligar na importação, na lista e nas rotas
**Files:** Modify `server/billing.js` (gravar após `applyBilling`), `server/store.js` (`notasCaixariaSemPedido` junta), `server/notasRoutes.js` (`GET/POST/DELETE /sem-pedido/clientes-ignorados`); Test `tests/instrucoesDoRelatorioRotas.test.ts` e `tests/avisoNotasSemPedido.test.ts` (segue passando).
**Consumes:** Task 2.
- [ ] **Step 1 (RED):** teste de `unirCargas(daCarteira, doRelatorio)` (pura, em `instrucoesDoRelatorio.js`): sem repetir a mesma Inst. Filial, carteira vence; e de `avisarNotasSemPedido` avisando uma carga `semInstrucaoFechada` nova uma vez só (reler não repete).
- [ ] **Step 2:** rodar → falha.
- [ ] **Step 3:** implementar `unirCargas`; em `syncFile` (billing.js) chamar `guardarInstrucoesDoRelatorio(gravar(), parsed.groups)` dentro de try/catch (falha só registra no console); `notasCaixariaSemPedido` devolve `unirCargas(...)`; rotas só Administração/TI (`gereSistema`).
- [ ] **Step 4:** rodar testes novos + `avisoNotasSemPedido`, `notasSemPedido`, `acessoEquipes`; `node --check server/index.js`.
- [ ] **Step 5:** commit `feat: relatório de faturamento alimenta as notas sem pedido`.

### Task 4: Tela
**Files:** Modify `src/api.ts`, `src/cargas/NotasSemPedidoCards.tsx`, CSS do painel (`src/anomalias.css` ou o css que o painel já usa); typecheck/build.
- [ ] **Step 1:** tipo `CargaCaixariaSemPedido` ganha `semInstrucaoFechada?: boolean`, `clientes`; `api.clientesIgnorados()`, `api.ignorarCliente(nome)`, `api.reativarCliente(nome)`.
- [ ] **Step 2:** linha da carga com selo "Sem instrução fechada" e botão "Ignorar cliente" (um por cliente da carga; recarrega a lista); rodapé com os clientes ignorados e "Reativar".
- [ ] **Step 3:** `npm run typecheck` e `npm run build` limpos; suíte completa comparada por nome com a base (`✖`): nenhuma falha nova.
- [ ] **Step 4:** commit `feat: selo e corte por cliente nas notas sem pedido`.
