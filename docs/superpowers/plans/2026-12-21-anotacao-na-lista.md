# Anotação por entrega na Lista — plano

**Goal:** campo `listNote` por entrega, editável só na visão Lista de Cargas. **Spec:** `docs/superpowers/specs/2026-12-21-anotacao-na-lista-design.md`.

## Review Focus
- Anotação vazia/espaços vira `null`; mais de 300 caracteres é recusado (400); entrega ESC não aceita.
- Reimportar a planilha não apaga a anotação.
- Quadro, Calendário e detalhe do pedido não mostram o campo.

### Task 1: servidor
Files: `server/store.js` (DELIVERY_COLUMNS, CREATE TABLE, `mapDelivery`, `updateDelivery`, lista de campos restritos ESC), `server/historicoPedido.js` (`mudancasEntrega`: frase `anotação da lista "…"` / `anotação da lista removida`), `server/index.js` (validar `listNote`, ≤300, repassar). Test: `tests/anotacaoLista.test.ts`, `tests/historicoPedido.test.ts`.
Steps: testes primeiro (RED) → implementar → `node --test` nos dois arquivos.

### Task 2: cliente
Files: `src/types.ts` (`Delivery.listNote`, `DeliveryPatch.listNote`, `OutboxEntry.listNote`), `src/sync.ts` (`deliveryPatch`), `src/screens/cargas/CarrosLista.tsx` + `src/cargas.css` (seta, cartão por entrega, ponto). Verificação: `npm run typecheck`.
