# Pôr produtos de costume — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Botão "Pôr produtos de costume" na etapa 4 da Montagem PÇS que põe, em cada loja sem produto, o(s) produto(s) PÇS da última entrega dela (ou o mais comum do grupo), com quantidade vazia e último preço.

**Architecture:** O servidor lê as cópias dos pedidos emitidos e devolve, no `panorama`, a última entrega PÇS de cada loja (`costume`). Uma função pura no front decide o produto de cada parada (loja → grupo → nada). A tela só liga o botão a essa função e ao `aplicar` que já existe.

**Tech Stack:** Node + `node:sqlite` (server), React + TypeScript (src), `node:test` (tests/*.test.ts).

**Spec:** `docs/superpowers/specs/2026-12-04-produtos-de-costume-design.md`

## Global Constraints

- Quantidade sugerida sempre 0 (vazia); preço pela regra atual `precoAnterior(cliente, codigo)`.
- Só produtos do cadastro `emissor_produtos` com categoria `PÇS` ou vazia (vazia conta como PÇS, como no histórico).
- Operação 3: a loja é o `destino`; senão o `cliente`. Chave por `chaveCliente`. `SEM DESTINO`/escritório (`ESC…`, código `0`) não contam.
- Parada que já tem produto não é alterada.
- Testes só com dados fictícios. Nada de dados reais no GitHub.
- Textos da tela em português, frase simples.

## Review Focus

1. Loja que recebeu em op. 3 num pedido e op. 9 em outro: vale a entrega mais recente, por data do clone (empate: número do pedido). → teste na Task 1.
2. Última entrega da loja só com produto CXS/fora do cadastro: usar a entrega PÇS anterior, não ficar vazia. → teste na Task 1.
3. Parada sem cliente resolvido e sem grupo: fica em `semHistorico`, sem erro. → teste na Task 2.
4. Grupo cujo único membro com histórico é a própria parada (já tratada por loja) ou nenhum: não inventa produto. → teste na Task 2.
5. Clicar duas vezes: a segunda não duplica nada (paradas já têm produto). → teste na Task 2.

---

### Task 1: Servidor — `costumePorLoja` no panorama

**Files:**
- Modify: `server/montagemPcs.js` (nova função após `ultimosPrecos`; `panorama` ganha `costume`)
- Modify: `src/api.ts` (`PanoramaPcs.costume`)
- Test: `tests/montagemPcs.test.ts`

**Interfaces:**
- Produces: `export function costumePorLoja(db): Record<string, { codigos: string[]; numero: string; data: string }>` — chave = `chaveCliente(loja)`.
- Produces: `panorama(db).costume` com o mesmo formato; em `src/api.ts`: `costume: Record<string, { codigos: string[]; numero: string; data: string }>`.

- [ ] **Step 1: Write the failing test** `'produto de costume: última entrega PÇS da loja, op. 3 pelo destino, CXS e fora do cadastro não contam'`

Banco de teste com `emissor_pedidos_clonagem` e `emissor_produtos (codigo, descricao, unidade, peso, categoria)` com `P1` (PÇS), `P2` (''), `C1` (CXS). Clones:
- `2600` 2026-11-01: `{operacao: 9, cliente: 'SUP BETA SUL (2222)', produtos: [{codigo:'P1'}]}`
- `2601` 2026-11-08: `{operacao: 3, cliente: 'CD BETA (9001)', destino: 'SUP BETA SUL (2222)', produtos: [{codigo:'P2'},{codigo:'P1'}]}`, `{operacao: 9, cliente: 'REDE ALFA LOJA CENTRO (111)', produtos: [{codigo:'P1'}]}`
- `2602` 2026-11-15: `{operacao: 9, cliente: 'REDE ALFA LOJA CENTRO (111)', produtos: [{codigo:'C1'},{codigo:'X9'}]}`, `{operacao: 3, cliente: 'CD BETA (9001)', destino: 'SEM DESTINO', produtos: [{codigo:'P1'}]}`

```ts
const c = m.costumePorLoja(db);
assert.deepEqual(c['2222'], { codigos: ['P2', 'P1'], numero: '2601', data: '2026-11-08' });
assert.deepEqual(c['111'], { codigos: ['P1'], numero: '2601', data: '2026-11-08' }); // 2602 só CXS/fora do cadastro
assert.equal(c['9001'], undefined); // quem fatura em op. 3 não é a loja
assert.equal(Object.keys(c).length, 2);
assert.deepEqual(m.panorama(db).costume['2222'].codigos, ['P2', 'P1']);
assert.deepEqual(m.costumePorLoja(banco()), {}); // sem tabelas do Emissor
```

- [ ] **Step 2: Run** `node --test tests/montagemPcs.test.ts` — Expected: FAIL, `m.costumePorLoja is not a function`.
- [ ] **Step 3: Implement `costumePorLoja(db)`** seguindo `ultimosPrecos` (mesma leitura tolerante a JSON quebrado e tabela ausente); loja = `ehOperacao3 ? destino : cliente`; códigos por `codigoDoProduto`, sem repetir, na ordem da entrega; entrega sem nenhum código PÇS do cadastro é ignorada; clones já vêm ordenados, então a última gravação vence. Ligar em `panorama` como `costume`. Tipo em `src/api.ts`.
- [ ] **Step 4: Run** `node --test tests/montagemPcs.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** `server/montagemPcs.js src/api.ts tests/montagemPcs.test.ts` — "Montagem PÇS: produto de costume por loja no panorama".

### Task 2: Front — decidir o produto de cada parada

**Files:**
- Create: `src/montagem/costume.ts`
- Test: `tests/costume.test.ts`

**Interfaces:**
- Consumes: formato `costume` da Task 1.
- Produces:
```ts
export type Costume = Record<string, { codigos: string[]; numero: string; data: string }>;
export interface SugestaoCostume { chave: string; codigos: string[]; de: 'loja' | 'grupo' }
export function sugerirCostume(
  paradas: { chave: string; grupo_id: number | null; temProduto: boolean }[],
  costume: Costume,
  chaveClienteDa: (chaveLoja: string) => string | null,   // loja → chave do cliente
  lojasDoGrupo: (grupoId: number) => string[],            // chaves de loja do grupo
): { sugestoes: SugestaoCostume[]; semHistorico: string[] }  // semHistorico = chaves de parada
```
Regra: parada com `temProduto` é pulada (nem sugestão nem semHistorico). Loja com `costume[chaveClienteDa(chave)]` → `de: 'loja'`. Senão, com grupo: entre as outras lojas do grupo com costume, conta cada código uma vez por loja; vence o mais frequente, empate pela `data` mais recente (depois `numero`) → `codigos: [vencedor]`, `de: 'grupo'`. Senão → `semHistorico`.

- [ ] **Step 1: Write the failing tests** em `tests/costume.test.ts`:
  - `'loja com histórico usa os próprios produtos'` → `{ chave: 'a', codigos: ['P2','P1'], de: 'loja' }`.
  - `'loja sem histórico usa o produto mais comum do grupo; empate pelo mais recente'` → grupo com `b:[P1]`(11-01), `c:[P1]`(11-02), `d:[P3]`(11-20) dá `P1`; com `b:[P1]`(11-01), `d:[P3]`(11-20) dá `P3`.
  - `'sem cliente, sem grupo ou grupo sem histórico fica em semHistorico'` → `chaveClienteDa` devolve `null`; grupo só com a própria parada → `semHistorico: ['x']`, `sugestoes: []`.
  - `'parada que já tem produto não entra em nada (segundo clique não duplica)'` → `temProduto: true` ⇒ fora das duas listas.
- [ ] **Step 2: Run** `node --test tests/costume.test.ts` — Expected: FAIL, módulo não existe.
- [ ] **Step 3: Implement `sugerirCostume`** em `src/montagem/costume.ts` (sem React, sem imports da tela).
- [ ] **Step 4: Run** `node --test tests/costume.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** `src/montagem/costume.ts tests/costume.test.ts` — "Montagem PÇS: regra do produto de costume".

### Task 3: Tela — botão na etapa 4

**Files:**
- Modify: `src/screens/MontagemPcsScreen.tsx` (`ProdutosDaCarga` e a chamada dele)
- Modify: `src/moderno.css` (aviso `.mpcs-costume-aviso`)

**Interfaces:**
- Consumes: `sugerirCostume` (Task 2); `dados.costume` (Task 1); `clienteSugerido`/`clienteDa`, `chaveCliente`, `precoAnterior`, `aplicar`, `abrirProduto` já existentes.

- [ ] **Step 1: Ligar** — `ProdutosDaCarga` recebe `onPorCostume: () => { postos: number; semHistorico: string[] }` (calculado no componente pai, que tem `dados`, grupos e `clienteDa`). Para cada sugestão, põe cada código com `qtd: 0` e `preco` de `precoAnterior(cliente, codigo)?.preco ?? 0`, e abre os cartões (`abrirProduto`). `chaveClienteDa = (chave) => { const c = clienteDa({chave}) || clienteSugerido({chave}); return c ? chaveCliente(c) : null }`; `lojasDoGrupo` pelas `lojas` do `GrupoPcs`.
- [ ] **Step 2: Botão** "Pôr produtos de costume" (ícone `Sparkles`) antes de "Produto para várias lojas", desabilitado sem paradas. Depois do clique, aviso abaixo do cabeçalho: `Produtos postos em N loja(s).` + `Sem histórico: <nomes>.` quando houver; some quando a lista de paradas mudar.
- [ ] **Step 3: Verificar** — `npx tsc --noEmit -p .` sem erros; `npm run build` ok; `npm test` todos passando.
- [ ] **Step 4: Ver na tela** — instância local (porta 8799, cópia do banco), pedido 2653 com 4 lojas, clicar o botão: lojas com histórico ganham produto com quantidade vazia e ficam pendentes; segundo clique não muda nada; screenshot a 1366×768.
- [ ] **Step 5: Commit e PR** `src/screens/MontagemPcsScreen.tsx src/moderno.css docs/superpowers/specs/2026-12-04-produtos-de-costume-design.md docs/superpowers/plans/2026-12-04-produtos-de-costume.md` — branch `montagem-produtos-costume` a partir de `origin/acompanhamento`; perguntar antes de juntar.
