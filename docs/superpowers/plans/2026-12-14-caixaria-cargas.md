# Instrução nas Cargas — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Goal:** A carga criada ao gerar um pedido de caixaria recebe Inst. Filial, placa, motorista e transportadora.

**Architecture:** O pedido gerado grava uma linha em `transporte_instrucao` (número + unidade); `refreshAutoFields` já a aplica na carga com a precedência existente.

**Spec:** `docs/superpowers/specs/2026-12-14-caixaria-cargas-design.md`

## Global Constraints
- Repositório público: testes só com dados inventados.
- Sem tabela, coluna ou tela nova. `npm test` e `npm run typecheck` antes do commit.

## Review Focus
1. Pedido sem nenhum dado da JBS (digitado à mão): carga como hoje, sem linha gravada.
2. Placa digitada à mão na carga: gerar de novo não a troca.
3. Número reaproveitado em outra unidade: não herda os dados do anterior.
4. Pedido com PÇS e CXS no mesmo número: só a caixaria recebe.
5. PDF de instrução recebido depois: substitui o que veio do pedido.

### Task 1: Gravar o transporte do pedido gerado
**Files:** Modify `server/transporteInstrucao.js`, `server/emissorPedidos.js`, `server/cargaDoPedido.js`; Test `tests/cargaTransporte.test.ts`
**Interfaces:**
- `gravarTransporteDoPedido(db, clone): void` — apaga as linhas daquele número e grava `{numero, sigla, instFiliais, placas, motoristas, transportadoras}` a partir das entregas do clone (mesma normalização de `placasDe`/`nome`); sem nenhum dado, só apaga. Ignora clone com `importado`.
- `esquecerTransporte(db, numero): void` — chamada em `removerCargasDoPedido` e `renumerarCargasDoPedido` (nesta, move para o número novo).
- `POST /pedidos` chama `gravarTransporteDoPedido` e depois `refreshAutoFields()`; falha vira aviso, sem derrubar a geração.

- [ ] Testes pela rota: carga com `plates`, `branch_instruction` e marcas `_auto = 1`; um caso por item do Review Focus; excluir e renumerar.
- [ ] Ver falhar, implementar, ver passar; suíte inteira.
- [ ] Commit `feat: a carga do pedido de caixaria recebe os dados da instrução`.
