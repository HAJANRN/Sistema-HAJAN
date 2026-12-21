# Anotação por entrega na visão Lista de Cargas (design curto)

**Pedido:** "coloque um pequeno canto para anotações na parte de listas de carga, design moderno" → "anotação por entrega, visível apenas na parte de lista" → compartilhada com a equipe (aprovado).

- Campo novo `list_note` por entrega (até 300 caracteres), separado de `note` e `observation`, que o detalhe do pedido já usa. Aparece só na visão Lista.
- Lista: a linha do carro ganha uma seta que expande um cartão por entrega (sem ESC) com um campo de texto. Salva ao sair do campo, pelo fluxo de sempre (`PATCH /api/orders/:id/deliveries/:seq`, fila offline). Linha fechada mostra um ponto quando há anotação.
- Entra no histórico do pedido ("anotação da lista"), como as outras edições. Cliente ESC não tem anotação (mesma regra dos outros campos).
- Fora: Quadro, Calendário e detalhe do pedido não mostram o campo.
- Escolhas minhas: 300 caracteres; quem acessa Cargas edita; some com o pedido.
