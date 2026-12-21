# Itens das notas do Drive Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** As notas vindas do Drive levam a lista de itens (código e peso), para o produto do pedido mostrar as notas que têm o código dele.

**Architecture:** A tabela `notas_drive` ganha a coluna `itens` (JSON). A sincronização grava os itens que `lerXmlNota` já devolve. `comoNotaDoFaturamento` converte a coluna em `items: [{code, kg}]`, o formato de `BillingInvoiceItem`. O front (`invoicesForProduct`) não muda.

**Tech Stack:** Node, `node:sqlite`, `node:test` (`npm test` = `node --test tests/*.test.ts`).

**Spec:** `docs/superpowers/specs/2026-12-21-itens-das-notas-do-drive-design.md`

## Global Constraints

- Vínculo só por código do produto; nunca por nome ou peso.
- Duas notas com o mesmo produto: o produto mostra as duas.
- A coluna nova entra pelo mesmo mecanismo de `COLUNAS_TRANSPORTE`; a próxima sincronização relê tudo sozinha (limpeza de `META_DESDE`), sem botão.
- Nota só com PDF (sem XML) continua sem itens.
- Fazer a mudança numa branch nova a partir de `acompanhamento`, em worktree: o clone tem alterações sem commit na branch `feat/alertas-por-pessoa`. Um pull request só por dia: juntar com outras mudanças de hoje.

## Review Focus

- XML com item de código vazio ou quantidade 0: o item é ignorado, a nota não quebra.
- Banco antigo sem a coluna `itens` (`SELECT *` não traz o campo): `items` fica `[]`, sem erro.
- JSON inválido ou `NULL` na coluna: `items` fica `[]`.
- Mesmo código repetido em duas linhas da mesma nota: os pesos são somados num item só.
- Código com espaços ao redor: gravado sem espaços, para bater com o código do pedido.

---

### Task 1: Gravar os itens na sincronização do Drive

**Files:**
- Modify: `server/driveNotas.js` (`COLUNAS_TRANSPORTE` ~L84, `inserirXml` ~L240-258, chamada `inserirXml.run` ~L316)
- Test: `tests/driveNotas.test.ts`

**Interfaces:**
- Produces: coluna `notas_drive.itens` (TEXT), JSON `[{codigo: string, quantidade: number}]`, sem repetição de código, só quantidade > 0. Função exportada `itensDaNota(itens): string` que monta esse JSON a partir de `lerXmlNota(...).itens`.

- [ ] **Step 1: Escrever os testes que falham** em `tests/driveNotas.test.ts`
  - `itensDaNota agrupa códigos repetidos, tira espaços e ignora vazio ou quantidade 0`: entrada `[{codigo:' 151 ',quantidade:1000},{codigo:'151',quantidade:535.64},{codigo:'',quantidade:5},{codigo:'9',quantidade:0}]`; esperado `JSON.parse(itensDaNota(...))` igual a `[{codigo:'151',quantidade:1535.64}]`.
  - `itensDaNota devolve "[]" para lista ausente`: `itensDaNota(undefined)` é `'[]'`.
  - `sincronizar grava os itens da nota`: usar `driveFalso()` já existente; após `sincronizarNotas`, `SELECT itens FROM notas_drive WHERE numero = '107096'` dá `[{codigo:'1',quantidade:10}]` (o XML do teste tem `cProd` 1, `qCom` 10.000).
  - `tabela antiga ganha a coluna itens e a próxima sincronização relê tudo`: criar `notas_drive` com o esquema antigo e uma linha em `notas_drive_meta` com a chave de `META_DESDE`; chamar `prepararTabelas`; a coluna `itens` existe e a linha de meta sumiu (copiar o padrão de um teste existente de migração do arquivo, se houver).

- [ ] **Step 2: Rodar e ver falhar:** `node --test tests/driveNotas.test.ts`; esperado: FAIL (`itensDaNota` não existe, coluna ausente).

- [ ] **Step 3: Implementar**
  - Acrescentar `'itens'` a `COLUNAS_TRANSPORTE` (ou lista irmã com o mesmo laço de `ALTER TABLE`; manter o nome claro).
  - Exportar `itensDaNota(itens): string` em `server/driveNotas.js`: agrupa por código aparado somando quantidade, descarta código vazio e quantidade não positiva, devolve `JSON.stringify` da lista.
  - Incluir `itens` no `INSERT ... ON CONFLICT DO UPDATE` de `inserirXml` e passar `itensDaNota(nota.itens)` no `run` (mesma posição na lista de colunas e de `?`).

- [ ] **Step 4: Rodar e ver passar:** `node --test tests/driveNotas.test.ts`; esperado: PASS.

- [ ] **Step 5: Commit**
```bash
git add server/driveNotas.js tests/driveNotas.test.ts
git commit -m "feat: grava os itens das notas do Drive"
```

### Task 2: Entregar os itens como `items` da nota

**Files:**
- Modify: `server/notasDaEntrega.js` (`comoNotaDoFaturamento`, L179)
- Test: `tests/notasDaEntrega.test.ts`

**Interfaces:**
- Consumes: linha de `notas_drive` com `itens` (string JSON, `null` ou ausente), vinda de `SELECT *` em `notasDriveDasEntregas` (`server/store.js`); nada a mudar lá.
- Produces: `comoNotaDoFaturamento(nota)` passa a devolver também `items: Array<{code: string, kg: number}>`, `[]` quando não há itens válidos.

- [ ] **Step 1: Escrever os testes que falham** em `tests/notasDaEntrega.test.ts`, usando o helper `nota(...)` do arquivo com `extra = { itens: ... }`
  - `a nota do Drive leva os itens no formato do faturamento`: `itens: '[{"codigo":"151","quantidade":2535.64}]'` → `comoNotaDoFaturamento(nota(1,'11111111000101',{itens}))` tem `items` igual a `[{code:'151',kg:2535.64}]`.
  - `itens ausentes, nulos ou JSON inválido viram lista vazia`: três casos (`undefined`, `null`, `'{quebrado'`) → `items` é `[]`.
  - `duas notas com o mesmo produto: as duas aparecem no produto`: importar `invoicesForProduct` de `../src/types.ts`; duas notas com item 151 → `invoicesForProduct([n1, n2], {code:'151', ...})` devolve as duas, e um produto `999` devolve nenhuma. Se importar `src/types.ts` no teste do servidor não funcionar, mover só esta asserção para `tests/` junto de outro teste que já importe de `src/`.

- [ ] **Step 2: Rodar e ver falhar:** `node --test tests/notasDaEntrega.test.ts`; esperado: FAIL (`items` indefinido).

- [ ] **Step 3: Implementar** em `comoNotaDoFaturamento` a chave `items`, via helper local `itensDoBanco(valor): BillingInvoiceItem[]`: aceita string JSON ou array, `try/catch` para JSON inválido, mantém só itens com código e quantidade > 0, mapeia `codigo → code` e `quantidade → kg`.

- [ ] **Step 4: Rodar tudo:** `npm test`; esperado: tudo PASS, nenhum teste existente quebrado.

- [ ] **Step 5: Conferência manual** (cópia de teste do banco, nunca o servidor em produção): rodar uma sincronização, abrir o pedido do print (SUPERCOP ATACADO, produto 151) e ver o chip das notas 530898 e 530899 sob o produto; "Notas sem produto identificado" some.

- [ ] **Step 6: Commit**
```bash
git add server/notasDaEntrega.js tests/notasDaEntrega.test.ts
git commit -m "feat: notas do Drive levam os itens para o vínculo com o produto"
```

## Self-review

- **Cobertura da spec:** coluna e releitura (Task 1), itens na sincronização (Task 1), `items` na nota (Task 2), duas notas no mesmo produto (Task 2), JSON inválido (Task 2), PDF sem itens (sem mudança, `itens` fica `NULL`).
- **Desvio da spec:** o SELECT de `notasDoPedido` (`driveNotas.js` ~L380) não é alterado. Ninguém lê itens dali, porque o caminho da tela usa `SELECT *` em `store.js`. Fica de fora por YAGNI.
- **Tipos:** `itensDaNota` devolve string JSON com `{codigo, quantidade}`; `comoNotaDoFaturamento` lê esses mesmos nomes e entrega `{code, kg}`.
