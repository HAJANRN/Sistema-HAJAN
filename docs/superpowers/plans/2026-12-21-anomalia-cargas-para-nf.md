# Anomalia de Cargas também em Anomalias de NF — Plano

> **For agentic workers:** execute com superpowers:executing-plans, tarefa a tarefa.

**Goal:** "Salvar anomalia" numa entrega cria a anomalia de NF (uma por NF de venda) e a ficha da NF mostra os arquivos da entrega.
**Architecture:** colunas `pedido_id`/`entrega_seq` em `anomalias`; função `registrarAnomaliaDaEntrega` em `server/anomalias.js`; mapa motivo→tipo em `server/anomaliaDaEntrega.js` que também escolhe as NFs da entrega; a rota `anomalia/salvar` chama e responde com `anomaliasNf`; rota `GET /api/anomalias/:id/arquivos` lê os anexos da entrega; ficha mostra a lista.
**Tech Stack:** Node `node:sqlite`, Express, React/TS.
**Spec:** docs/superpowers/specs/2026-12-21-anomalia-cargas-para-nf-design.md

## Global Constraints
- Tipo novo `outro`, rótulo "Outros", em `server/anomalias.js` `TIPOS` **e** `src/anomalias/regras.ts` `TIPOS` (tests/anomalias.test.ts confere que são iguais).
- Motivo→tipo: falta_peso→quebra_peso; falta_pecas, falta_peso_peca, falta_caixa, troca_palete→troca_falta_peca; sobra_peso→sobra_peso; qualidade, sem_vacuo, produto_invertido, camera_fria→qualidade; todos os demais→outro.
- Só notas de venda (`invoiceKindOf(n) === 'venda'`) de `invoicesForDelivery(order, delivery)` (importar de `../src/types.ts`).
- Anomalia cancelada/encerrada nunca é recriada nem alterada. Falha aqui nunca impede salvar a anomalia da entrega.
- Sem textos explicativos longos na tela; português.

## Review Focus
- Salvar duas vezes não duplica (teste na Tarefa 1 e 2).
- Entrega sem NF de venda, NF fora de `notas_drive`, devolução/revenda: não criam e explicam o motivo.
- Entrega com 2 NFs: 2 anomalias, observação de "cancele a que não se aplica".
- Anexo apagado/novo depois aparece/some na ficha (lido na hora).
- Ficha de anomalia criada à mão (sem entrega) não mostra a seção de arquivos.

---

### Task 1: Núcleo no servidor
**Files:** Modify `server/anomalias.js`, `src/anomalias/regras.ts`; Create `server/anomaliaDaEntrega.js`; Test `tests/anomaliaDaEntrega.test.ts`, `tests/anomalias.test.ts` (segue passando).
**Interfaces:**
- Produces `registrarAnomaliaDaEntrega({ nfs: string[], tipo: string, pedidoId: string, entregaSeq: number, observacao: string }, db?) → Array<{ anomalia, criada: boolean } | { motivo: string }>` (em `server/anomalias.js`).
- Produces `tipoDoMotivo(motivo: string): string` e `anomaliaDaEntrega(pedido, entrega, db?) → { criadas: Anomalia[], reaproveitadas: Anomalia[], motivos: string[] }` (em `server/anomaliaDaEntrega.js`; `pedido` = resultado de `getOrder`, `entrega.reason` obrigatório).
- [ ] **Step 1: testes (RED)** em `tests/anomaliaDaEntrega.test.ts` com banco em memória (padrão de `tests/anomalias.test.ts`: `drive.prepararTabelas`, `a.prepararAnomalias`, notas fictícias): `tipoDoMotivo` mapeia cada motivo da tabela e `'outro'` para `erro_faturamento`/`desconto_preco`/`atraso_entrega`/`cadastro`/`divergencia_pedido`; criar uma anomalia por NF de venda com `pedido_id`, `entrega_seq`, tipo e observação com o motivo; segunda chamada não duplica (`reaproveitadas` com 1); NF fora de `notas_drive` → motivo "NF x não está nas notas do Drive"; devolução e revenda ignoradas; sem NF de venda → `motivos` com texto "entrega sem nota de venda"; duas NFs → 2 criadas e observação contém "Entrega com 2 notas"; anomalia da NF já `cancelada` não é recriada (motivo "já cancelada").
- [ ] **Step 2: rodar** `node --test tests/anomaliaDaEntrega.test.ts` → falha (módulo não existe).
- [ ] **Step 3: implementar.** `anomalias.js`: acrescentar `{ valor: 'outro', rotulo: 'Outros' }` a `TIPOS`; `COLUNAS_NOVAS.pedido_id = "TEXT NOT NULL DEFAULT ''"` e `entrega_seq = 'INTEGER'`; `registrarAnomaliaDaEntrega` reaproveita `notaPeloNumero`, `criarAnomalia({tipo, chave_nf, observacoes})`, dedupe por (nf, tipo) não terminal (grava `pedido_id/entrega_seq` por UPDATE direto se ainda vazios), terminal → `{motivo}`. `regras.ts`: mesmo tipo em `TipoAnomalia` e `TIPOS`. `anomaliaDaEntrega.js`: `MOTIVO_PARA_TIPO` e a seleção das NFs (`invoicesForDelivery` + só venda), observação `Criada da entrega do pedido <tipo> <número> (<REFUSAL_LABELS[motivo]>)` + `Entrega com N notas: cancele a que não se aplica.` quando N>1 + observação da entrega se houver.
- [ ] **Step 4: rodar** `node --test tests/anomaliaDaEntrega.test.ts tests/anomalias.test.ts tests/anomaliaDoEmail.test.ts tests/anomaliasRegras.test.ts` → tudo passa.
- [ ] **Step 5: commit** `feat: anomalia de NF criada a partir da entrega`.

### Task 2: Ligar ao "Salvar anomalia" e arquivos na rota
**Files:** Modify `server/index.js` (rota `anomalia/salvar`), `server/anomaliasRoutes.js`; Test `tests/anomaliaDaEntregaRoutes.test.ts`.
**Interfaces:**
- Consumes `anomaliaDaEntrega(pedido, entrega)` (Task 1).
- Produces resposta de `POST .../anomalia/salvar` com campo extra `anomaliasNf: { criadas: {id,nf,tipo}[], reaproveitadas: {id,nf,tipo}[], motivos: string[] }`; `GET /api/anomalias/:id/arquivos → { pedidoId, entregaSeq, arquivos: Attachment[] }` (`[]` quando a anomalia não tem entrega ligada ou o pedido sumiu). Em `anomaliasRoutes.js`: `criarRouterAnomalias`-estilo não existe; exportar `arquivosDaAnomalia(anomalia, getOrder)` pura para teste.
- [ ] **Step 1: testes (RED):** `arquivosDaAnomalia` devolve os anexos da entrega certa (ignora outras entregas do pedido), `[]` sem ligação, `[]` com pedido inexistente; `avisarCriadas(criadas, criarNotificacao)` chama o aviso `avisoDaAnomalia(a, 'aviso')` uma vez por criada e engole erro do aviso.
- [ ] **Step 2: rodar** → falha.
- [ ] **Step 3: implementar:** em `anomalia/salvar`, depois de gerar o resumo, `try { const r = anomaliaDaEntrega(fresh, atual); avisar criadas; anomaliasNf = ... } catch (e) { console.error(...); anomaliasNf = { criadas: [], reaproveitadas: [], motivos: ['erro ao criar a anomalia de NF'] } }` e incluir na resposta. A rota `/:id/arquivos` usa `getOrder` de `./store.js`; deve ser declarada **antes** de `/:id`.
- [ ] **Step 4: rodar** os testes novos + `node --test tests/anomalias.test.ts` → passam; `node --check server/index.js`.
- [ ] **Step 5: commit** `feat: Salvar anomalia cria a anomalia de NF e a ficha lê os arquivos`.

### Task 3: Tela
**Files:** Modify `src/api.ts` (`anomaliaArquivos(id)`), `src/screens/anomalias/FichaAnomalia.tsx` (seção "Arquivos da entrega"), `src/screens/OrderDetail.tsx` ou onde `anomalia/salvar` é usado (mostrar quantas anomalias de NF foram criadas), `src/moderno.css`/`src/anomalias.css`; typecheck/build.
**Interfaces:** Consumes `GET /api/anomalias/:id/arquivos` (Task 2) e o campo `anomaliasNf` da resposta de salvar.
- [ ] **Step 1:** `api.anomaliaArquivos(id)` e tipo da resposta de salvar com `anomaliasNf`.
- [ ] **Step 2:** na ficha, quando houver arquivos: bloco com nome, tamanho e link `/api/attachments/<id>` (abrir em nova aba), selo "Resumo" para `kind === 'resumo'`; sem bloco quando vazio. Sem texto explicativo.
- [ ] **Step 3:** onde o salvar mostra o resultado, uma linha curta ("Anomalia de NF criada: NF 123") ou o motivo quando nenhuma foi criada.
- [ ] **Step 4:** `npm run typecheck` e `npm run build` limpos; suíte completa comparada por nome com a base (`✖`): nenhuma falha nova.
- [ ] **Step 5: commit** `feat: arquivos da entrega na ficha da anomalia de NF`.
