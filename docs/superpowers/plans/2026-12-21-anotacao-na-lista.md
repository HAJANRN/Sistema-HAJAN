# Anotação do pedido na Lista — plano

**Goal:** campo `listNote` por pedido, visível e editável na visão Lista. **Spec:** `docs/superpowers/specs/2026-12-21-anotacao-na-lista-design.md`.

## Review Focus
- Anotação vazia/espaços vira `null`; mais de 300 caracteres é recusado (400); mexer nela não altera placas nem instrução.
- Reimportar a planilha não apaga a anotação.
- Clicar na anotação não abre o pedido; Esc não salva.

### Task 1: servidor
`server/store.js` (`ORDER_COLUMNS`, `mapOrder`, `updateOrderFields`), `server/historicoPedido.js` (`mudancasPedido`), `server/index.js` (validação ≤300). Testes: `tests/anotacaoPedido.test.ts`, `tests/historicoPedido.test.ts`.

### Task 2: cliente
`src/types.ts`, `src/api.ts`, `src/sync.ts` (fila `kind: 'pedido'`), `src/screens/cargas/NotaDoPedido.tsx`, `CarrosLista.tsx`, `src/cargas.css`. Verificação: `tsc` e build.
