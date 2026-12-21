# Anotação do pedido na visão Lista de Cargas (design curto)

**Pedido:** "uma anotação por pedido, que apareça sem precisar clicar, uma visão mais macro, moderno e com alto UX". Substitui a primeira versão (uma anotação por entrega, em cartões expansíveis).

- Campo novo `list_note` em `orders` (até 300 caracteres), compartilhado com a equipe. Não é apagado ao reimportar a planilha (`ORDER_COLUMNS`).
- Lista: nova coluna "Anotação" logo depois do Pedido, sempre visível. Vazia mostra "+ Anotar"; preenchida mostra o texto num bloco âmbar (até 3 linhas; o texto inteiro no `title`).
- Edição no próprio lugar: clicar abre o campo (cresce com o texto); Enter ou sair salva, Shift+Enter quebra a linha, Esc descarta; contador a partir de 240; um ✓ aparece ao salvar. Salva pelo fluxo de sempre (`PATCH /api/orders/:id`, fila offline) e entra no histórico (`Anotação: "antes" → "depois"`).
- Teclado: a anotação é um botão (Enter/Espaço abrem a edição); clicar nela não abre o pedido.
- Fora: Quadro, Calendário e detalhe do pedido não mostram o campo.
- Escolhas minhas: 300 caracteres; quem acessa Cargas edita; some com o pedido.
