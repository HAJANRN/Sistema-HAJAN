# Calendário de Cargas: redesenho para leitura rápida — desenho

Data: 2026-12-09. Status: aguardando aprovação.

## Intenção e por quê

A tela atual (Cargas → Calendário) está poluída: cada entrega é um cartão de 4 linhas com até 3 etiquetas coloridas sem legenda; cada dia mostra 4 cartões e esconde o resto em "+14 mais" (não dá para saber quantas entregas o dia tem); a faixa "A agendar (186)" ocupa a primeira tela com cartões grandes e "+178 mais"; e o vocabulário ("Rota", "agendar", frases explicando o arrastar) não explica nada a quem nunca viu o sistema. A equipe quer que **uma pessoa que nunca viu entenda sozinha**. Quem usa: a equipe de Logística (e Administração/TI), em computador de escritório, às vezes no celular.

Trabalho principal do calendário: (1) ver quantas entregas há em cada dia e o que está pendente; (2) ver o detalhe de um dia; (3) dar data aos clientes que exigem agendamento, arrastando.

## Metas

- O mês mostra **volume, não detalhes**: cada dia traz o total de entregas, quanto já foi concluído e, só quando existe, um sinal do que exige ação.
- O detalhe de um dia aparece ao clicar, em um painel ao lado (computador) ou abaixo (celular).
- Quem nunca viu entende: uma frase de legenda em português simples, sem siglas, e nomes de ação claros.
- Cor só para o que exige ação: "precisa de data" (âmbar) e "chega depois do agendado" (vermelho). O resto é neutro.
- Todas as funções atuais continuam: arrastar para agendar, abrir o pedido, navegar entre meses, "Hoje".

## Não-metas e anti-metas

- Sem visão de semana nesta etapa. Sem mudança nos dados, no servidor nem nas outras visões (Lista, Quadro, Do dia, Histórico).
- Sem biblioteca nova.
- Anti-meta: voltar a esconder entregas atrás de "+N mais". Nada fica escondido: o dia mostra o total e o painel lista todas.
- Anti-meta: decoração. Nenhuma cor, borda ou etiqueta sem informação.

## Decisões do usuário

- Abordagem **A**: o mês mostra o volume e o detalhe abre ao clicar (as alternativas, semana como visão principal e cartões enxutos, foram descartadas).
- A pessoa que nunca viu o sistema precisa entender sozinha.

## Restrições

- Reusar as cores, a fonte (Inter) e os componentes do sistema (`src/styles.css`: `--paper`, `--surface`, `--ink`, `--muted`, `--line`, `--ok`, `--warn`, `--bad`; `src/cargas.css` para o que é do calendário).
- A lógica de dados do calendário já existe e é testada: `ItemAgenda` em `src/cargas/calendario.ts` (campos `agendavel`, `agendado`, `atrasado`, `status`, `dia`, `hora`, `viaMaps`), `agruparPorDia`, `semAgendamento(pedidos, periodo)`, `alvoDoArraste`. O arrastar grava com `patchDelivery(pedido, seq, { scheduledAt })`.
- Teclado e leitor de tela: cada dia é um botão com nome completo; foco visível; respeitar movimento reduzido.
- Um mês real tem cerca de 100 pedidos e 300 entregas, com dias de 14 ou mais entregas.

## Abordagens consideradas

- **A. Mês em volume + painel do dia (escolhida).** Resolve o excesso porque o detalhe só aparece sob demanda e nada é cortado.
- **B. Semana como visão principal.** Mostra horários, mas é a mudança maior e exige mais tela.
- **C. Cartões enxutos de uma linha.** Menor mudança, mas um dia com 14 entregas continua apertado.

## Desenho

### Plano visual (minhas escolhas)

- **Cor:** a paleta que o sistema já usa. Fundo `--paper` (#f4f5f2), superfícies `--surface` branco, texto `--ink`/`--muted`, linhas `--line`. Verde `--ok` (#1d7a4b) só na barra de progresso; âmbar `--warn` para "precisa de data"; vermelho `--bad` para atraso; azul `--blue` para o dia selecionado e o foco.
- **Tipo:** Inter, a do sistema. Número do dia e total em peso 600; texto de apoio em `--muted`, sem caixa alta.
- **Memorável:** a **barra de progresso no fim de cada dia**. É o único elemento "gráfico"; todo o resto fica quieto.
- Texto em frase normal ("Quarta, 9 de dezembro", "14 entregas"), sem eyebrows em caixa alta.

### Estrutura

```
 Calendário        ‹  Dezembro de 2026  ›   [Hoje]        Tipo: [Caixaria ▾]
 Cada quadrado é um dia: o número mostra as entregas previstas e a barra, as já concluídas.
 ● precisa de data   ● chega depois do agendado

 ┌ Seg ┬ Ter ┬ Qua ┬ Qui ┬ Sex ┬ Sáb ┬ Dom ┐   ┌ Quarta, 9 de dezembro ────────┐
 │ 30  │ 1   │ 2   │ 3   │ 4   │ 5   │ 6   │   │ 14 entregas · 6 concluídas    │
 │     │ 8   │ 11  │ 9   │ 13  │ 1   │ 1   │   │                               │
 │     │▓▓░░ │▓▓▓░ │▓░░░ │▓▓▓▓ │     │     │   │ 08:00 Supershow     ✓ Entregue │
 │     │●2   │     │●1 ● │     │     │     │   │       Natal · Pedido 4830      │
 │ ... │     │     │     │     │     │     │   │ 09:30 Mirassol      Em rota    │
 └─────┴─────┴─────┴─────┴─────┴─────┴─────┘   │ ● Precisa de data   [Abrir]    │
                                                 └───────────────────────────────┘
 [Dia]  [A agendar (186)]   ← abas do painel
```

### Célula do dia

Número do dia; total de entregas; barra (concluídas ÷ total); e, só quando existir, um ponto âmbar com a quantidade que precisa de data e um ponto vermelho com a quantidade que chega depois do agendado. Dia sem entregas: só o número, apagado. Dias de outro mês: mais claros. Hoje: contorno azul. Fim de semana: tom mais claro (não há descarga). O dia selecionado fica destacado. Cada célula é um botão: `aria-label` "9 de dezembro, 14 entregas, 2 precisam de data".

### Painel (abas "Dia" e "A agendar")

- **Dia:** título com o dia por extenso e uma linha-resumo ("14 entregas · 6 concluídas · 2 precisam de data"). Lista **de todas** as entregas do dia por hora. Cada linha: hora, cliente (destaque), cidade e número do pedido, estado em texto com um pontinho de cor (entregue, em rota, no cliente, pendente). Etiqueta só nas exceções: "Precisa de data" (âmbar) e "Chega depois do agendado" (vermelho). Clicar na linha abre o pedido. O selo "Rota/Maps" some das linhas; a origem da previsão vai no texto de ajuda (`title`) da hora.
- **A agendar:** a lista dos clientes que ainda precisam de data neste mês (`semAgendamento` com o período da grade), agrupada pelo dia de entrega do pedido, cada linha com cliente, cidade e pedido. Uma frase no topo: "Arraste um cliente para o dia em que ele vai receber." Aba com a contagem.
- **Arrastar:** continua nos dois lugares: linhas da aba "A agendar" e linhas do painel do dia que sejam agendáveis (para mudar a data). As células aceitam soltar e destacam o alvo. Quem não arrasta (teclado, celular) abre o pedido pelo clique na linha, onde está o campo de data.

### Comportamento

- Ao abrir, seleciona hoje (se for do mês mostrado) ou o primeiro dia com entregas; trocar de mês seleciona o primeiro dia com entregas (ou hoje, se estiver nele).
- A legenda de duas linhas fica sempre visível, no topo.
- No celular: a grade fica compacta (número, total e pontos), e o painel desce para baixo da grade.

## Minhas decisões (a confirmar)

1. Duas abas no painel ("Dia" e "A agendar") em vez de uma faixa acima do calendário.
2. O selo "Rota/Maps" sai da tela e a origem da previsão vira texto de ajuda na hora.
3. Todas as entregas do dia aparecem no painel, sem corte.
4. A barra mostra concluídas (entregue ou recusado) sobre o total do dia; "agendado" deixa de ter etiqueta própria (ter data não exige ação).
5. Sem animação além do estado de foco/destaque ao arrastar.

## Deixado para quem constrói

- Divisão dos componentes (grade, célula, painel, aba "A agendar") e nomes dos arquivos, mantendo a lógica pura em `src/cargas/calendario.ts` com testes.
- Função pura do resumo do dia (total, concluídas, a agendar, atrasadas) e a regra do dia selecionado ao abrir/trocar de mês, com testes.
- Medidas, tamanhos de fonte e espaçamentos, e o comportamento no celular.
- Remover o código dos limites "+N mais" que deixarem de ser usados.

## Adendo: pedidos posteriores do usuário (mesmo dia)

- Calendário maior e com o **nome do cliente dentro de cada dia** (visão macro). Isso substitui a meta de “mostrar só o volume”: a grade agora tem até 4 clientes por dia, nome em até 2 linhas, e “+ N clientes” abre o painel do dia. O painel passou para baixo da grade, na largura toda.
- **Arrastar qualquer entrega não finalizada**, não só as de clientes que exigem agendamento (`alvoDoArraste` usa `movel`). O objetivo é acompanhar onde o carro está. Como o pedido só mostrava o campo de data para clientes com agendamento, ele agora também aparece quando já existe uma data, para poder removê-la.
- No celular a grade volta a mostrar só número, total e as marcas de ação; os nomes ficam no painel.
