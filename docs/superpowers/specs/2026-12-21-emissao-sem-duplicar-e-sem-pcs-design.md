# Emissão de caixaria: sem pedido duplicado e sem PÇS por engano (design curto)

## Problema (medido no backup de 21/12 08:30 e no código da `acompanhamento`)
1. **Duplicado.** SPG 161 e SPG 162 (Alta Floresta, embarque 04/12, instrução 983192, os mesmos 9 pedidos JBS)
   saíram com 34 min de diferença. O 162 trocou 7 dos 9 clientes por "ESC JBS - Kassius". O bloqueio
   "a instrução já tem o pedido nº X" só existe no lote (`semDuplicar`, `server/emissorPedidos.js:279`).
   Na emissão normal só se barra o mesmo número na mesma categoria.
2. **PÇS por engano.** Produto sem categoria vira "PÇS" em silêncio (`emissorPedidos.js:346`), e "mesmo
   número em outra categoria" é tratado como outro pedido. Resultado provável: o cartão PÇS 3883 ao lado do
   CXS 3883 (4 entregas = 3 ESC + a entrega 6, que leva o código 1570). O catálogo tem 125 produtos sem
   categoria e o código 1570 repetido; o mapa do catálogo guarda a última linha, a sem categoria.
   Este item ainda não foi confirmado com o banco de hoje depois das 08:30.

## Objetivo
- A mesma instrução (ou o mesmo pedido JBS) não ganha um segundo pedido sem o operador dizer que quer.
- Pedido de caixaria nunca vira PÇS sem querer: se há produto fora de caixaria, a emissão para e diz qual.

## Fora do escopo (ficam para depois)
- Por que a segunda emissão do SPG 162 trocou os clientes por ESC (ainda sem causa).
- Limpar o cadastro: os 125 produtos sem categoria e o código 1570 duplicado.
- A numeração trocada (3844 → 3883) e o histórico de mudanças de cliente/ordem/carro.

## Abordagens
- **A1 (escolhida):** o servidor checa sempre, em qualquer tela; só deixa passar com confirmação explícita.
  A2 (só avisar) foi descartada: o aviso já aparece hoje e o 162 saiu mesmo assim.
- **B1 (escolhida):** recusar produto fora de CXS/CHQ/SPG em pedido de caixaria. B2 (herdar a categoria do
  pedido) foi descartada: esconde erro de cadastro.

## Design
**A1 — `POST /api/emissor/pedidos` (`server/emissorPedidos.js`)**
- A checagem `pedidosJaFeitos(entregasBrutas)` passa a rodar em toda emissão, não só com `semDuplicar`.
  Regra de "já feito" como hoje: bate o pedido JBS ou a Inst. Filial com um pedido registrado.
- Correção de pedido (`substituir: true`): os números que batem e são o próprio `numero` da emissão não
  contam; só vale se bater outro número.
- Se há pedido já feito: resposta 409 com `{ error: 'a instrução já tem o pedido nº X', duplicado: true,
  numeros: [...] }`.
- Novo campo de envio `emitirMesmoAssim?: boolean` (`src/api.ts`, `PedidoEnvio`): quando `true`, a checagem
  não bloqueia. O lote continua com `semDuplicar` (sem confirmação possível).
- `src/screens/emissor/GerarPedido.tsx`: no 409 com `duplicado`, `window.confirm("A instrução já tem o
  pedido nº X. Emitir outro mesmo assim?")`; sim reenvia com `emitirMesmoAssim: true`, não cancela.

**B1 — mesma rota**
- Depois de montar as entregas (produtos de entregas não ESC): se algum produto tem categoria CXS, CHQ ou
  SPG e algum outro produto está fora dessas (vazia ou PÇS, mesmo depois de herdar do catálogo), a emissão
  falha com 400: `produto(s) fora de caixaria: <código – descrição> (entrega N). Ajuste a categoria no
  cadastro antes de emitir.`
- Pedido só de PÇS, ou só de ESC, não muda.

## Decisões minhas (pode trocar)
- A checagem usa a regra de hoje (pedido JBS ou Inst. Filial); não olha unidade e data.
- Pedido misto CXS + PÇS passa a ser recusado. Em dezembro não houve nenhum; em novembro houve 3785, 3787
  e 3788, do Emissor Local.
- Enquanto o cadastro não for limpo, o 1570 sem categoria vai recusar. A mensagem diz qual produto ajustar.

## Testes
- Emitir a mesma instrução duas vezes → 2ª dá 409 `duplicado`; com `emitirMesmoAssim: true` → 200.
- Corrigir o pedido (`substituir: true`) com a própria instrução → 200, sem 409.
- Pedidos JBS que batem com outro número no `substituir` → 409.
- Pedido de caixaria com produto de categoria vazia → 400 citando o código; sem esse produto → 200.
- Pedido só PÇS → 200 (não muda).
- Lote com `semDuplicar` segue igual.
