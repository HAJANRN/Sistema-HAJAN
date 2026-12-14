# Caixaria lista e detalhe — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Goal:** A Caixaria em abas, com os grupos do relatório em lista e detalhe.

**Spec:** `docs/superpowers/specs/2026-12-14-caixaria-visual-design.md`

## Global Constraints
- O Revisor de pedidos não muda. Sem biblioteca nova. `npm test`, `npm run typecheck`, `npx vite build`.

## Review Focus
1. Trocar de aba não perde relatório lido, grupo escolhido nem pedido digitado.
2. Busca que esconde o grupo aberto, ou não acha nada.
3. Grupo já gerado continua exigindo "Gerar mesmo assim".
4. Ler outro relatório volta ao primeiro grupo e limpa a confirmação.
5. Tela estreita: lista em cima do detalhe, sem rolagem lateral da página.

### Task 1: Cálculos da lista
**Files:** Create `src/emissor/grupos.ts`; Test `tests/gruposCaixaria.test.ts`
- `resumoDosGrupos(grupos) -> { total, semPedido, comPedido, pesoAGerar }` (kg; "sem pedido" é tudo que não é `gerado`).
- `indicesDaBusca(grupos, busca) -> number[]` por sigla, unidade ou Inst. Filial, sem diferenciar maiúsculas.
- `pesoDoGrupo(grupo) -> number`, `placasDoGrupo(grupo) -> string[]` (sem repetir).

### Task 2: Componentes
- `jbsComum.tsx` (selo, faixa, tabela, avisos, botões, campo de PDF) e `InstrucoesFechadas.tsx` saem de `ImportarJbs.tsx` sem mudar comportamento.
- `GruposRelatorio.tsx`: resumo, busca, cartões, detalhe.
- `ImportarJbs.tsx` guarda o relatório lido e mostra o painel da aba: `({ aba, dispatch, base, onAbrir })`.
- `EmissorPedidoScreen.tsx`: abas só na Caixaria; "Digitar pedido" reúne o formulário.
- Conferir no navegador com o relatório real, largo e estreito.
