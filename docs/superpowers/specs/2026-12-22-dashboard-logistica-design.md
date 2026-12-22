# Dashboard logístico: o que precisa de atenção primeiro

## Por que
A equipe abre o painel e precisa ver de relance como está a operação e onde agir, numa tela bonita.

## Objetivos
- Situação clara sem ler tabela nem fazer conta.
- Cada número leva aos pedidos que o formam.
- Peso certo.

## Não objetivos
- Não muda status, pedidos nem a tela de Cargas.
- Sem textos explicativos na tela.

## Abordagens
- **A. Atenção primeiro (escolhida):** quatro alertas, progresso de hoje, semana e lista curta. Responde "está bem?" e "onde mexo?". É a mais trabalhosa.
- B. Semana em calendário: boa para planejar, esconde os problemas dentro dos dias.
- C. Tela atual redesenhada: rápida, continua sem dizer o que fazer.

## Tela, de cima para baixo
1. **Quatro alertas** (últimos 30 dias até hoje; "sem instrução" também olha os pedidos que ainda vão entregar), cada um um botão que filtra a lista:
   - Atrasadas: data de entrega passada e status "em rota" ou "no cliente".
   - Sem atualização: data passada e ainda "pendente".
   - Sem instrução: pedidos pela mesma regra de Cargas (`semInstrucao.ts`).
   - Anomalias abertas: anomalias do módulo Anomalias que não estão encerradas nem canceladas.
2. **Hoje:** uma barra com entregues, no cliente, em rota, pendentes e recusadas.
3. **Semana (seg a dom):** uma coluna por dia com as mesmas cores; inclui os dias que ainda vão chegar.
4. **Lista:** os itens do alerta escolhido, mais antigos primeiro, 10 por vez; clicar abre o pedido (anomalia abre em Anomalias).
5. **Resumo do período:** o seletor atual (30 dias, mês, ano), os totais com peso e a tabela por tipo, compactos.

## Regras
- Entregas ESC ficam fora das contas, como em Cargas.
- Data da entrega é a do pedido (`deliveryDate`), como hoje.
- Peso do pedido: `totalKg`; sem ele, soma do peso das entregas; sem ela, o peso faturado; sem nenhum, o pedido conta em "N sem peso" ao lado do total.
- Funciona no celular (alertas em 2 por linha) e respeita "reduzir movimento".

## Com quem implementa
Componentes, cores (as de status que o sistema já usa) e organização dos arquivos. As contas vão em funções puras testadas, fora da tela.
