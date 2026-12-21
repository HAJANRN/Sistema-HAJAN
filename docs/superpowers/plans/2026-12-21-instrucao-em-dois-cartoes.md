# Inst. Filial em dois cartões e emissão em dobro Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A tela confirma antes de salvar uma Inst. Filial que já está em outro pedido (A), e a emissão de caixaria avisa quando há um cartão da mesma unidade sem instrução ligada (B).

**Architecture:** A é uma função pura em `src/instrucaoRepetida.ts` chamada nos dois pontos da tela que gravam a Inst. Filial. B é um módulo `server/cartoesParecidos.js` chamado em `POST /api/emissor/pedidos`, que reaproveita o `emitirMesmoAssim` do PR #211.

**Tech Stack:** Node, Express, `node:test` (`npm test`), React + TypeScript + Dexie (`npm run typecheck`).

**Spec:** `docs/superpowers/specs/2026-12-21-instrucao-em-dois-cartoes-design.md`

## Global Constraints

- Branch `feat/instrucao-em-dois-cartoes`, empilhada sobre `fix/emissao-sem-duplicar` (PR #211 aberto): o B usa `emitirMesmoAssim` e a checagem de duplicado de lá.
- Comparar Inst. Filial só pelos dígitos, mínimo 4 dígitos.
- B: cartões `type = 'CXS'`, mesma `route` da unidade, embarque a até 7 dias, `number` diferente do pedido. "Sem instrução ligada" = vazia, ou fora de `emissor_instrucoes_jbs` e `notas_drive`, ou de outra unidade em `emissor_instrucoes_jbs`. Tabela ausente conta como "não conhecida".
- B pula com `substituir` ou `emitirMesmoAssim`; o lote (`semDuplicar`) nunca passa.
- Mensagem do 409 do B começa com `há pedido(s) da mesma unidade sem instrução ligada` e leva `parecidos: true`.
- Testes: ligar `node_modules` por junção e ter `data/hajan.db` de teste; a suíte completa tem 41 falhas da base. Antes de remover o worktree, `rmdir` na junção. Não dar push nem abrir PR sem o ok do usuário.

## Review Focus

- Instrução com pontos ("984.917") contra "984917": conta como a mesma.
- O próprio pedido nunca conta contra si mesmo (A e B).
- B com tabelas `emissor_instrucoes_jbs` ou `notas_drive` ausentes não derruba a emissão.
- B não avisa por cartão de outra unidade, fora dos 7 dias, ou com instrução da própria unidade.
- Pedido sem CXS (só PÇS) não passa pelo B.

---

### Task 1: Confirmar Inst. Filial repetida na tela (A)

**Files:**
- Create: `src/instrucaoRepetida.ts`
- Modify: `src/screens/OrderDetail.tsx` (função `save` do campo editável, ~L533-538), `src/screens/SemInstrucao.tsx` (botão Confirmar)
- Test: `tests/instrucaoRepetida.test.ts`

**Interfaces:**
- Produces: `outrosComAInstrucao(pedidos: Pick<Order,'id'|'number'|'route'|'shipDate'|'branchInstruction'>[], atualId: string, texto: string): Array<{ number: number; route: string; shipDate: string | null }>` e `perguntaInstrucaoRepetida(texto: string, outros: ReturnType<typeof outrosComAInstrucao>): string` (texto da confirmação). Dígitos de `texto` com menos de 4 → `[]`.

- [ ] **Step 1: Testes que falham** (`tests/instrucaoRepetida.test.ts`, importa de `../src/instrucaoRepetida.ts`): `"984.917" bate com "984917"`; `o próprio pedido não conta`; `menos de 4 dígitos não conta`; `pedido sem instrução não conta`; `perguntaInstrucaoRepetida cita número, rota e dia/mês` (texto casando `/984\.917.*3873.*CGR.*11\/12/`).
- [ ] **Step 2: Rodar e ver falhar:** `node --test tests/instrucaoRepetida.test.ts`; esperado: FAIL (módulo não existe).
- [ ] **Step 3: Implementar** as duas funções em `src/instrucaoRepetida.ts` (sem importar Dexie; só tipos). Na tela: em `OrderDetail.tsx`, antes de `patchOrderFields(order, patch)` quando `field === 'branchInstruction'` e há texto, ler `db.orders.toArray()`, calcular `outros` e, se houver, `window.confirm(pergunta)`; cancelar faz `setDraft(server)` e não grava. Em `SemInstrucao.tsx`, o botão Confirmar faz a mesma checagem antes de `patchOrderFields`.
- [ ] **Step 4: Rodar:** `node --test tests/instrucaoRepetida.test.ts` PASS e `npm run typecheck` sem erros.
- [ ] **Step 5: Commit** `feat: tela confirma Inst. Filial que já está em outro pedido`.

### Task 2: Avisar cartão parecido sem instrução na emissão (B)

**Files:**
- Create: `server/cartoesParecidos.js`
- Modify: `server/emissorPedidos.js` (após a checagem de duplicado, antes de `catalogo`), `src/screens/emissor/GerarPedido.tsx`
- Test: `tests/cartoesParecidos.test.ts` (unidade, banco em memória) e `tests/emissaoSemDuplicar.test.ts` (rota)

**Interfaces:**
- Produces: `cartoesParecidos(db, { sigla: string, embarque: string /* AAAA-MM-DD */, numero: string }): Array<{ numero: string; rota: string; embarque: string; instrucao: string }>` em `server/cartoesParecidos.js`; 409 com `{ error, parecidos: true, cartoes }`.

- [ ] **Step 1: Testes que falham.** `tests/cartoesParecidos.test.ts` com `DatabaseSync(':memory:')` criando `orders (id, type, number, route, ship_date, branch_instruction)`, `emissor_instrucoes_jbs (inst_filial, unidade)` e `notas_drive (inst_filial)`: `acha o cartão sem instrução da mesma unidade`; `acha cartão cuja instrução é de outra unidade` (984917 → CGR, cartão NVR); `não acha cartão com instrução da própria unidade`; `não acha outra unidade, fora dos 7 dias, o próprio número nem cartão não CXS`; `instrução só em notas_drive conta como conhecida`; `sem as tabelas auxiliares, cartão com instrução digitada conta como não conhecido e nada quebra`. Em `tests/emissaoSemDuplicar.test.ts`: `409 parecidos quando há cartão da mesma unidade sem instrução` (inserir em `orders` com `DatabaseSync(api.db)` um CXS 'MRB' com `branch_instruction` vazio e embarque de hoje, e emitir MRB), `emitirMesmoAssim` → 200, `substituir` → 200, `lote` → 409 parecidos. Os testes existentes dessa rota que emitem MRB precisam continuar passando: se algum falhar por causa de cartões criados em outros testes, usar sigla/embarque próprios nos testes novos.
- [ ] **Step 2: Rodar e ver falhar:** `node --test tests/cartoesParecidos.test.ts tests/emissaoSemDuplicar.test.ts`; esperado: FAIL.
- [ ] **Step 3: Implementar** `cartoesParecidos` (consulta `orders`; carrega dígitos conhecidos de `emissor_instrucoes_jbs` e `notas_drive` com `try/catch` para tabela ausente; mapa dígitos → unidade de `emissor_instrucoes_jbs`). Na rota, depois do bloco de duplicado: só se as categorias do pedido incluem CXS (`categoriasDoPedido(entregas)`, que já existe a esta altura) e `!(emitirMesmoAssim || substituir) || semDuplicar`; devolve 409 conforme as Global Constraints. Como `entregas` é montada depois da checagem de duplicado, posicionar o B depois de `resumoPedido` (junto ao `emitidoDe`), não antes. Na tela, em `GerarPedido.tsx`, tratar o prefixo novo como o da instrução repetida (confirma "Emitir mesmo assim?" e reenvia com `emitirMesmoAssim: true`).
- [ ] **Step 4: Rodar:** os dois arquivos PASS; `npm run typecheck` sem erros.
- [ ] **Step 5: Suíte completa** `npm test`: as mesmas 41 falhas da base (comparar com a base em worktree separado), nenhuma nova; se um teste existente falhar por emitir MRB com cartões já criados, corrigir o teste sem mudar a intenção e registrar.
- [ ] **Step 6: Commit** `feat: emissão avisa cartão da mesma unidade sem instrução ligada`.

## Self-review

- **Cobertura da spec:** A (Task 1, tela e botão Confirmar), B (Task 2: módulo, rota, tela), lote bloqueado (teste), `substituir` livre (teste), tabela ausente (teste).
- **Posição do B na rota:** a spec dizia "após a checagem de duplicado"; como precisa das categorias do pedido, fica depois de `resumoPedido`, ainda antes de `emitidoDe` e de qualquer gravação.
- **Tipos:** `outrosComAInstrucao` e `perguntaInstrucaoRepetida` usam o mesmo formato `{number, route, shipDate}`; `cartoesParecidos` devolve `{numero, rota, embarque, instrucao}`, e a mensagem do 409 usa esses campos.
