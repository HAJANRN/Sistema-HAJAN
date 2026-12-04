# Montagem PÇS: "Pôr produtos de costume"

## Por quê
Cada cliente recebe um produto certo (traseiro de boi, traseiro de vaca, dianteiro c/ cupim casado…).
Hoje o operador lembra de cabeça e põe loja por loja. A quantidade e o preço mudam toda semana;
o que se repete é **qual produto** cada loja leva.

## O que é
Um botão **"Pôr produtos de costume"** no cabeçalho da etapa 4 (Produtos) da aba Montagem PÇS.
Um clique põe, em cada loja da carga que ainda não tem produto, o(s) produto(s) de costume dela,
com **quantidade vazia** e **preço do último pedido** (a mesma regra de preço de hoje).

## Regra do "produto de costume"
- Fonte: as cópias dos pedidos já emitidos (`emissor_pedidos_clonagem`), as mesmas do último preço.
- Loja da entrega: o `destino` quando a entrega é operação 3 (o `cliente` é quem fatura);
  senão o `cliente`. Chave da loja pela mesma regra de `chaveCliente`.
- Só produtos PÇS do cadastro (categoria PÇS; produto fora do cadastro não entra).
- **Da própria loja:** os produtos da entrega mais recente dela que tinha produto PÇS.
- **Sem histórico da loja:** o produto mais frequente nas últimas entregas das outras lojas do
  mesmo grupo (empate: o mais recente).
- Sem nada: a loja fica sem sugestão, e a tela diz quais ficaram de fora.

## Comportamento
- Loja que já tem produto não é mexida (não duplica, não apaga).
- Depois do clique, a etapa 4 mostra os cartões por produto já abertos; cada loja fica
  "pendente" até ter quantidade, então nada passa sem o operador ver.
- Aviso curto: "Produtos postos em N loja(s). Sem histórico: A, B." Os nomes das lojas sem
  sugestão ficam visíveis até a carga mudar.
- Botão desabilitado sem lojas na carga.

## Fora do escopo
- Quantidade sugerida (muda toda semana).
- Pôr produto automaticamente ao incluir a loja (opção B, descartada: mexe sem pedir).
- Dica por loja na ordem de entrega (opção C, descartada: um clique por loja).

## Abordagens consideradas
- **A. Botão na etapa 4 (escolhida):** um clique preenche a carga toda; a etapa 4 já agrupa por
  produto, então o operador só digita as quantidades.
- B. Automático ao pôr a loja: rápido, mas altera a carga sem pedir (pedido antigo, reordenar).
- C. Dica em cada loja: visível, mas um clique por loja.

## Para quem vai construir
- O servidor calcula o mapa `costume: { porLoja: {chave: [codigos]}, }` no `panorama` (junto de
  `precos`); a tela resolve o grupo e o fallback. Teste com dados fictícios.
- Escolhas de nome, texto do aviso e posição exata do botão ficam com quem constrói.
