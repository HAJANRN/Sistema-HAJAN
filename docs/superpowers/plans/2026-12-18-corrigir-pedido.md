# Corrigir pedido — plano

> Execução: `superpowers:executing-plans`, na própria sessão.

**Goal:** depois de corrigir um pedido, a tela mostra que a correção valeu e o que mudou.

**Architecture:** o servidor compara o clone anterior com o novo ao substituir, grava o resultado em
`emissor_pedidos_correcoes` e o devolve na resposta. O Histórico ganha o botão "Corrigir", que abre o
formulário preenchido; Histórico e cartão de Cargas mostram o selo "Corrigido".

**Spec (aprovada em 2026-12-18):** (1) botão "Corrigir" no Histórico, mantendo o número; (2) resposta
ao salvar com a lista do que mudou, se o cartão em Cargas foi atualizado e os avisos; dizer também
quando nada mudou; (3) selo "Corrigido dd/mm hh:mm" no Histórico e no cartão, com a lista ao clicar.
Vale só para correções feitas depois de publicado. O botão fica para quem pode gerar pedidos.
Fora do escopo: ler PDF da JBS para corrigir.

## Constraints
- Textos em português simples. Repositório público: sem dados reais em testes.
- Número repetido em outra categoria é outro pedido: tudo é chaveado por número + categoria.

## Review Focus
- Entrega incluída antes das outras não pode aparecer como "todas mudaram" (casar por pedido JBS / cliente).
- Gerar de novo sem mudar nada diz "nada mudou".
- Excluir ou renumerar o pedido leva junto as correções.
- Cartão vindo de planilha ou erro em Cargas: dizer que o cartão não foi atualizado.

### Task 1: comparação e registro
Files: `server/correcoesPedido.js`, `tests/correcoesPedido.test.ts`.
- `diferencaPedido(antes, depois): string[]` sobre payloads de clone.
- `registrarCorrecao(db, {numero, categoria, mudancas, cartao}, agora)`, `listarCorrecoes(db)`,
  `renumerarCorrecoes(db, numero, categoria, novo)`, `excluirCorrecoes(db, numero, categoria)`.

### Task 2: servidor
Files: `server/emissorPedidos.js` (grava e devolve `correcao`; `GET /correcoes`), `server/gestaoEmitidos.js`.

### Task 3: telas
Files: `src/screens/PedidosScreen.tsx`, `src/screens/EmissorPedidoScreen.tsx`,
`src/screens/emissor/GerarPedido.tsx`, `src/App.tsx`, `src/api.ts`, `src/screens/SeloCorrigido.tsx`,
cartão de Cargas.
- Verificação: `npx tsc --noEmit -p .`, `npm test`, `npm run build`, e uso na tela local.
