# Títulos HAJAN ao lado do limite — Plano

> **For agentic workers:** superpowers:executing-plans.

**Goal:** mostrar os títulos HAJAN em aberto do grupo, com a data da posição, ao lado do saldo no painel de limite.
**Architecture:** módulo do servidor soma a posição por grupo; `/api/emissor/base` entrega; `PainelCredito` exibe.
**Tech Stack:** Node `node:sqlite`, Express, React/TS.
**Spec:** docs/superpowers/specs/2026-12-21-titulos-no-limite-design.md

## Global Constraints
- Não altera saldo, limite nem as importações. Sem textos explicativos longos. Grupo = `Terceiro Centralizador/Código` (campo `grupo`), o mesmo de `codigoCentralizador` do cliente.

## Review Focus
- Sem tabelas `abat_*` ou sem importação: resposta vazia, tela sem a informação, sem erro.
- Grupo com título e sem cliente na base não quebra.

### Task 1: Servidor
**Files:** Create `server/titulosPorGrupo.js`; Modify `server/emissorPedidos.js` (rota `/base`); Test `tests/titulosPorGrupo.test.ts`.
**Produces:** `titulosEmAbertoPorGrupo(db) → { posicaoEm: string | null, grupos: Record<string, number> }` (reais, 2 casas).
- [ ] Step 1 (RED): testes com banco em memória: soma por grupo (centavos→reais); `posicaoEm` vem de `abat_importacoes`; sem tabelas devolve `{ posicaoEm: null, grupos: {} }`.
- [ ] Step 2: rodar, falha. Step 3: implementar e ligar em `/base` (`titulosEmAberto`, `posicaoTitulos`). Step 4: rodar → passa; `node --check server/emissorPedidos.js`.
- [ ] Step 5: commit `feat: títulos HAJAN em aberto por grupo na base do emissor`.

### Task 2: Tela
**Files:** Modify `src/emissor/tipos.ts` (`BaseEmissor.titulosEmAberto?`, `posicaoTitulos?`), `src/screens/emissor/PainelCredito.tsx`; Test `tests/titulosNoLimite.test.ts` (função pura `textoDosTitulos`).
- [ ] Step 1 (RED): teste de `textoDosTitulos(valor, posicaoEm, limite)` em `src/emissor/titulosNoLimite.ts`: devolve `{ texto: 'títulos HAJAN R$ 1.000,00 · posição 18/12', acima: boolean }`; `null` quando não há valor.
- [ ] Step 2: rodar, falha. Step 3: implementar e usar na linha (aviso "Títulos HAJAN em aberto acima do limite" quando `acima`). Step 4: `npm run typecheck` e `npm run build`.
- [ ] Step 5: commit `feat: títulos HAJAN ao lado do saldo no painel de limite`.
