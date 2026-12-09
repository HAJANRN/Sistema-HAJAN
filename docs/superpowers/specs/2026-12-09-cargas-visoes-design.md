# Cargas: visões em lista, quadro e calendário — desenho

Data: 2026-12-09. Status: aguardando aprovação.

## Intenção e por quê

Na caixaria (pedidos `CXS`) muitos carros rodam ao mesmo tempo, e alguns clientes só recebem em data agendada. Hoje a aba **Cargas → Do dia** mostra cartões por dia, semana ou tudo. Com muitos carros ao mesmo tempo, fica difícil ver quem está onde, quem ainda não saiu e o que está agendado para quando.

Quem usa: a equipe que acompanha as entregas no dia a dia (o escritório).

## Metas

- **Lista:** uma linha por carro (pedido), para varrer muitos carros de uma vez.
- **Quadro:** colunas por situação do carro, para ver onde cada carro está.
- **Calendário:** os agendamentos de cada cliente nos dias certos, e um aviso do que ainda está sem agendamento.
- Funcionar offline como o resto da tela "Do dia": os dados vêm do banco local do navegador (Dexie), sem mudar o servidor.

## Não-metas e anti-metas

- Não mudar o status de entrega arrastando cartões nem editando na própria visão. Status e agendamento continuam sendo alterados no detalhe do pedido.
- Não mexer na tela "Do dia" atual nem no "Histórico". As visões novas ficam ao lado delas.
- Não criar alerta de atraso, nem relatório, nem exportação nesta primeira versão.
- Anti-meta: uma visão que mostre números diferentes dos cartões atuais para o mesmo pedido. Todas usam as mesmas regras de status e de situação.

## Abordagens consideradas

- **A. O carro como unidade em tudo.** Simples, mas o calendário perde o agendamento por cliente.
- **B. A entrega como unidade em tudo.** Boa para agenda, mas mistura carros e esconde o carro inteiro.
- **C. Misto (escolhida pelo usuário):** lista e quadro por carro, calendário por entrega, porque o agendamento é por cliente. Clicar em qualquer item abre o pedido, como hoje.

## Desenho

### Onde fica

Na aba Cargas, ao lado de "Do dia" e "Histórico", entram três botões: **Lista**, **Quadro** e **Calendário**. As três visões leem `db.orders` (Dexie) com `useLiveQuery`, como o `Dashboard`.

### Regras compartilhadas (um módulo puro, testável)

Um arquivo novo de lógica pura, sem React, com testes em `tests/`:

- **Situação do carro**, calculada das entregas, nesta ordem:
  1. `Finalizado`: todas as entregas entregues ou recusadas (a mesma regra de `isFinalizado` do `Dashboard`, reaproveitada, não duplicada).
  2. `No cliente`: alguma entrega está `no_cliente`.
  3. `Em rota`: alguma entrega está `em_rota`, ou parte já está finalizada e o resto pendente (o carro já saiu).
  4. `A sair`: todas as entregas pendentes, ou pedido sem entregas.
- **Progresso:** entregas finalizadas / total, e a próxima entrega pendente (primeiro cliente ainda não finalizado, na ordem de `seq`).
- **Entrega agendada:** tem `scheduledAt` (AAAA-MM-DD). Clientes ESC não são agendáveis (`isSchedulable`) e nunca entram no aviso de "sem agendamento".

### Lista

Uma linha por pedido: número, tipo, rota, placas, data de entrega, situação, progresso (por exemplo 3/7), próxima entrega e kg. Filtros: tipo, situação e pesquisa. Ordenação padrão por data de entrega.

### Quadro

Quatro colunas: **A sair**, **Em rota**, **No cliente**, **Finalizado**. Cada cartão é um carro: número, rota, placas, uma tira com uma bolinha por entrega colorida pelo status e a próxima entrega. Somente leitura.

### Calendário

Grade do mês. Cada entrega com `scheduledAt` aparece no dia agendado: cliente, cidade, número do pedido e cor do status. Acima da grade fica uma faixa **"Sem agendamento"** com as entregas da caixaria ainda sem data, que não são ESC e não estão finalizadas.

### Filtros e período

Tipo de pedido, com **Caixaria** como padrão (lembrado entre visitas, como `VIEW_KEY` do `Dashboard`). Lista e Quadro usam um período dia/semana/tudo, padrão semana; o Calendário navega por mês.

## Restrições

- Aplicação React + Vite, dados locais em Dexie, testes com `node --test tests/*.test.ts` só para lógica pura.
- Não existe biblioteca de calendário nem de arrastar no `package.json`. A grade do mês é feita à mão, com as utilidades de data de `src/utils.ts`.
- `Dashboard.tsx` já tem 1150 linhas. Nenhuma lógica nova entra nele; o código novo vai em `src/cargas/` e `src/screens/`.

## Decisões do usuário

- Usar a abordagem C (carro na lista e no quadro, entrega no calendário).
- Foco na caixaria.

## Minhas decisões (marcadas como minhas, a confirmar)

1. As quatro colunas do quadro e a regra de situação acima.
2. Visões somente leitura, sem arrastar para mudar status.
3. Faixa "Sem agendamento" no calendário.
4. Filtro de tipo presente nas três visões, com Caixaria como padrão.
5. Período padrão de semana em Lista e Quadro; mês no Calendário.
6. Os botões novos ficam na barra da aba Cargas, ao lado de "Do dia" e "Histórico".

## Deixado para quem constrói

- Nomes de arquivos e componentes, e o estilo visual, seguindo `styles.css`/`anomalias.css`.
- Como compartilhar o filtro e a pesquisa com o `Dashboard`, se der para reaproveitar `FiltroPesquisavel` sem copiar.
- Detalhes de acessibilidade (teclado no calendário, rótulos nas bolinhas de status).
- Estado vazio e de carregamento de cada visão.
