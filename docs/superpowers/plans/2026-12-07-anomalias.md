# Anomalias (1ª versão) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Aba "Anomalias" que substitui o Trello: cada anomalia nasce de uma NF, registra a data de cada etapa, mostra há quantos dias está parada, alerta título perto do vencimento sem boleto corrigido e tem um painel de valores e tempos.

**Architecture:** Regras puras (cálculos, prazos, etapas) em `src/anomalias/regras.ts`, testáveis e usadas pelo servidor e pela tela. Persistência em `server/anomalias.js` (tabela `anomalias` no banco do `gravar()`), rotas em `server/anomaliasRoutes.js` montadas em `/api/anomalias`. Tela React em `src/screens/AnomaliasScreen.tsx` + `src/screens/anomalias/*`, mesmo padrão de Vendas para a JBS.

**Tech Stack:** Node (node:sqlite, express), React + TypeScript, testes `node:test` (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-07-anomalias-design.md`

## Global Constraints

- Textos da interface em português; nada de dados reais em testes (clientes/NFs fictícios).
- Etapas, na ordem: `aviso` → `ce_enviada` → `ra_recebida` → `ap_recebida` → `desconto_solicitado` → `boleto_enviado` → `encerrada`; além de `cancelada` (exige motivo).
- Tipos: `quebra_peso`, `troca_falta_peca`, `sobra_peso`, `sobra_peca`, `qualidade`, `validade`, `prorrogacao`.
- % de quebra = `peso_faltante × 100 ÷ peso_faturado`; abaixo de 1% é "tolerado".
- Prazos padrão em horas: `aviso`→CE 24, `ce_enviada`→RA 24, `desconto_solicitado`→boleto 24. `ra_recebida` e `ap_recebida` **sem prazo padrão (null)** até a operação definir. Prazos ficam numa tabela `anomalias_prazos` editável.
- Alerta de título: vencimento em ≤ 3 dias (ajustável, chave `alerta_titulo_dias`) e etapa anterior a `boleto_enviado`, exceto `cancelada`/`encerrada`.
- Fora do escopo: texto da CE, ICMS, anexos, relatórios por planta/rota/motorista (mas `planta`, `motorista`, `rota`, `placa` são gravados).
- Fluxo de git do projeto: branch a partir de `origin/acompanhamento` no clone `C:\Users\Trabalho\HAJAN-git\Sistema-HAJAN`, arquivos em LF, commits conventional sem linhas de atribuição; merge só com OK do usuário.

## Review Focus

1. Peso faturado zero ou vazio → % de quebra `null`, nunca `Infinity`/`NaN` (teste na Task 1).
2. Vencimento do título não digitado → sem alerta, sem erro (Task 1).
3. Avançar etapa fora de ordem ou a partir de `encerrada`/`cancelada` → 400 (Task 2).
4. NF não encontrada em `notas_drive` → anomalia ainda pode ser criada com NF digitada (Task 2).
5. Etapa sem prazo definido (null) → "dias parada" aparece, mas nunca fica vermelha (Task 1).

---

### Task 1: Regras puras

**Files:**
- Create: `src/anomalias/regras.ts`
- Test: `tests/anomaliasRegras.test.ts`

**Interfaces:**
- Produces:
  - `type Etapa`, `type TipoAnomalia`, `const ETAPAS: Etapa[]`, `const TIPOS: {valor: TipoAnomalia, rotulo: string}[]`
  - `interface Anomalia { id, nf, cliente, planta, placa, motorista, rota, tipo, peso_faturado, peso_faltante, valor_faturado, valor_pedido, valor_aprovado, ce, ra, ap, vencimento_titulo (ISO date|''), etapa, datas: Partial<Record<Etapa,string>>, motivo_cancelamento, observacoes, criado_em }`
  - `percentualQuebra(pesoFaturado: number, pesoFaltante: number): number | null`
  - `quebraTolerada(pct: number | null): boolean` (pct < 1)
  - `proximaEtapa(e: Etapa): Etapa | null`
  - `diasParada(a: Anomalia, agora: Date): number` (desde `datas[a.etapa]`, inteiro arredondado para baixo)
  - `atrasada(a: Anomalia, prazosHoras: Partial<Record<Etapa, number|null>>, agora: Date): boolean`
  - `alertaTitulo(a: Anomalia, diasAlerta: number, agora: Date): boolean`
  - `diferencaAprovado(a: Anomalia): number | null` (`valor_aprovado - valor_pedido`; null se aprovado vazio)

- [ ] **Step 1: Escrever os testes**

```ts
test('% de quebra', () => {
  assert.equal(percentualQuebra(1000, 15), 1.5);
  assert.equal(percentualQuebra(0, 15), null);
  assert.equal(quebraTolerada(0.8), true);
  assert.equal(quebraTolerada(1.5), false);
  assert.equal(quebraTolerada(null), false);
});
test('etapas em ordem', () => {
  assert.equal(proximaEtapa('aviso'), 'ce_enviada');
  assert.equal(proximaEtapa('boleto_enviado'), 'encerrada');
  assert.equal(proximaEtapa('encerrada'), null);
  assert.equal(proximaEtapa('cancelada'), null);
});
test('atraso respeita prazo e ignora prazo nulo', () => {
  const agora = new Date('2026-12-07T12:00:00Z');
  const a = { ...base, etapa: 'aviso', datas: { aviso: '2026-12-06T00:00:00Z' } };
  assert.equal(diasParada(a, agora), 1);
  assert.equal(atrasada(a, { aviso: 24 }, agora), true);
  assert.equal(atrasada({ ...a, etapa: 'ra_recebida', datas: { ra_recebida: '2026-11-01T00:00:00Z' } }, { ra_recebida: null }, agora), false);
});
test('alerta de título', () => {
  const agora = new Date('2026-12-07T12:00:00Z');
  assert.equal(alertaTitulo({ ...base, etapa: 'ap_recebida', vencimento_titulo: '2026-12-09' }, 3, agora), true);
  assert.equal(alertaTitulo({ ...base, etapa: 'boleto_enviado', vencimento_titulo: '2026-12-09' }, 3, agora), false);
  assert.equal(alertaTitulo({ ...base, etapa: 'ap_recebida', vencimento_titulo: '' }, 3, agora), false);
  assert.equal(alertaTitulo({ ...base, etapa: 'cancelada', vencimento_titulo: '2026-12-08' }, 3, agora), false);
});
test('diferença pedido × aprovado', () => {
  assert.equal(diferencaAprovado({ ...base, valor_pedido: 500, valor_aprovado: 420 }), -80);
  assert.equal(diferencaAprovado({ ...base, valor_pedido: 500, valor_aprovado: null }), null);
});
```
(`base` = anomalia fictícia completa definida no topo do arquivo.)

- [ ] **Step 2:** `npm test` → falha (módulo inexistente).
- [ ] **Step 3:** Implementar `src/anomalias/regras.ts` com as assinaturas acima.
- [ ] **Step 4:** `npm test` → passa.
- [ ] **Step 5:** Commit `feat: regras das anomalias (quebra, etapas, prazos, alerta de título)`.

### Task 2: Banco e rotas

**Files:**
- Create: `server/anomalias.js`, `server/anomaliasRoutes.js`
- Modify: `server/index.js` (import + `app.use('/api/anomalias', anomaliasRouter)` junto de vendas-jbs)
- Test: `tests/anomalias.test.ts`

**Interfaces:**
- Consumes: `ETAPAS`, `TIPOS`, `proximaEtapa` da Task 1 (importar de `../src/anomalias/regras.ts` como o servidor já faz com outros módulos de `src`, ou duplicar as constantes num `.js` se o servidor não carrega `.ts` — verificar como `server/` importa de `src/` antes de decidir; registrar a decisão no commit).
- Produces (todas recebem `db` opcional, padrão `banco()`):
  - `prepararAnomalias(db)` → cria `anomalias` (colunas da `Anomalia`, `datas` em JSON) e `anomalias_prazos(chave TEXT PRIMARY KEY, valor REAL)` com os padrões das Global Constraints.
  - `criarAnomalia(entrada, db)` → valida tipo e NF/cliente obrigatórios; se `entrada.chave_nf` existir em `notas_drive`, preenche cliente (`destinatario`), planta (`inst_filial`), placa, peso e valor faturados; grava `datas.aviso = agora`.
  - `atualizarAnomalia(id, campos, db)` → só campos editáveis (não `etapa`/`datas`).
  - `avancarEtapa(id, db)` → erro 400 se `proximaEtapa` for null; grava a data da nova etapa.
  - `cancelarAnomalia(id, motivo, db)` → motivo obrigatório (400 sem ele).
  - `listarAnomalias(filtros, db)` / `obterAnomalia(id, db)`.
  - `lerPrazos(db)` / `salvarPrazos(prazos, db)`.
  - `buscarNotas(q, db)` → até 20 de `notas_drive` por número ou destinatário (para o campo de NF da tela).
- Rotas: `GET /`, `GET /:id`, `POST /`, `PUT /:id`, `POST /:id/avancar`, `POST /:id/cancelar`, `GET /prazos`, `PUT /prazos`, `GET /notas?q=`. Mesmo `falhar`/`responder` de `vendasJbsRoutes.js`.

- [ ] **Step 1: Testes** (banco `new DatabaseSync(':memory:')` com `notas_drive` criada por `prepararTabelas` de `driveNotas.js` e uma nota fictícia):
  - cria a partir de NF existente e herda cliente/planta/placa/pesos;
  - cria com NF digitada que não existe (campos vindos da entrada);
  - tipo inválido → status 400;
  - avançar de `aviso` grava `datas.ce_enviada`; avançar `encerrada` → 400;
  - cancelar sem motivo → 400; com motivo → etapa `cancelada`;
  - `lerPrazos` devolve `aviso: 24, ra_recebida: null`.
- [ ] **Step 2:** `npm test` → falha.
- [ ] **Step 3:** Implementar módulo e rotas; montar em `server/index.js`.
- [ ] **Step 4:** `npm test` → passa; `npx tsc --noEmit -p .` limpo.
- [ ] **Step 5:** Commit `feat: anomalias no banco e rotas /api/anomalias`.

### Task 3: Tela — lista e ficha

**Files:**
- Create: `src/screens/AnomaliasScreen.tsx`, `src/screens/anomalias/FichaAnomalia.tsx`, `src/anomalias.css`
- Modify: `src/api.ts` (tipos e chamadas `anomalias`, `anomalia`, `anomaliaCriar`, `anomaliaSalvar`, `anomaliaAvancar`, `anomaliaCancelar`, `anomaliaPrazos`, `anomaliaPrazosSalvar`, `anomaliaNotas`), `src/App.tsx` (rota `'anomalias'`, item "Anomalias", ícone `AlertTriangle` do lucide)

**Interfaces:**
- Consumes: rotas da Task 2; `percentualQuebra`, `quebraTolerada`, `diasParada`, `atrasada`, `alertaTitulo`, `diferencaAprovado`, `TIPOS`, `ETAPAS` da Task 1.

- [ ] **Step 1:** Lista: filtros por etapa, tipo e texto (cliente/NF); colunas cliente, NF, tipo, valor faturado, etapa, dias parada. Linha com classe `atrasada` quando `atrasada(...)`; selo "Título vence em X dias" quando `alertaTitulo(...)`. Botão "Nova anomalia".
- [ ] **Step 2:** Ficha: campo de NF com sugestões de `/notas?q=` (preenche ao escolher; aceita digitação livre); tipo; pesos com % de quebra calculado ao vivo e "tolerado" quando < 1%; valores pedido/aprovado com diferença; CE, RA, AP; vencimento do título (input date, com dica "ver no JBoletos"); planta, placa, motorista, rota; observações; linha do tempo das etapas com datas; botões "Avançar para <próxima etapa>" e "Cancelar" (pede motivo).
- [ ] **Step 3:** `npx tsc --noEmit -p .` e `npm run build` limpos.
- [ ] **Step 4:** Verificar no servidor de teste local (`scratchpad\tela-montagem.ps1`, porta 8799, cópia do banco): criar anomalia de uma NF, avançar etapas, cancelar outra, ver o vermelho e o alerta.
- [ ] **Step 5:** Commit `feat: aba Anomalias com lista e ficha`.

### Task 4: Painel e prazos

**Files:**
- Create: `src/screens/anomalias/PainelAnomalias.tsx`
- Modify: `src/screens/AnomaliasScreen.tsx` (abas "Lista" | "Painel" | "Prazos"), `src/anomalias/regras.ts` + teste (função `resumoPainel`)

**Interfaces:**
- Produces: `resumoPainel(lista: Anomalia[], agora: Date): { paradoPorEtapa: Record<Etapa, number>, paradoPorTipo: Record<TipoAnomalia, number>, tempoMedioHorasPorEtapa: Partial<Record<Etapa, number>>, pedidoMes: number, aprovadoMes: number }` — "parado" soma `valor_pedido` (ou `valor_faturado` se vazio) das que não estão `encerrada`/`cancelada`; tempo médio = média das horas entre a data de uma etapa e a da seguinte, só onde as duas existem; mês = `datas.ap_recebida` no mês de `agora`.

- [ ] **Step 1:** Teste de `resumoPainel` com 3 anomalias fictícias (uma encerrada, uma cancelada, uma em `ra_recebida`) conferindo cada total.
- [ ] **Step 2:** `npm test` → falha; implementar; → passa.
- [ ] **Step 3:** Painel com os números acima (cartões + tabela simples, sem biblioteca nova) e aba Prazos editando `anomalias_prazos` (horas por etapa, vazio = sem prazo; dias do alerta de título).
- [ ] **Step 4:** `npx tsc`, `npm test`, `npm run build`; conferir no servidor de teste.
- [ ] **Step 5:** Commit `feat: painel e prazos das anomalias`; `graphify update .`; PR para `acompanhamento`.
