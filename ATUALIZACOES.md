# Sistema HAJAN — Atualizações

Registro das alterações do sistema, uma entrada por atualização publicada. Entradas mais recentes no topo.

## 2026-12-09 — Cargas: clientes com agendamento, aviso e arrastar no calendário

**Tipo:** melhoria

- Só os clientes que exigem agendamento (Mar Vermelho, Supercop, RAB, Rede Mais, JL Medeiros, Supershow, Cerealista, Ágil, Mirassol, CD Show de Preço e SBC Atacadista) contam como "a agendar", em caixaria, charque e SPG. O campo de data do pedido passa a aparecer para eles também em charque e SPG.
- Quando chega um pedido novo com algum desses clientes, o sino avisa a Logística (um aviso por pedido).
- No calendário de Cargas esses clientes podem ser arrastados para outro dia, inclusive a partir da faixa "A agendar". As paradas seguintes do carro acompanham a nova data.
- Cartão com "chega depois do agendado" quando o carro não consegue cumprir a data combinada com o cliente.

## 2026-12-09 — Cargas: visões em lista, quadro e calendário

**Tipo:** melhoria

- A aba Cargas ganhou três visões novas, ao lado de "Do dia" e "Histórico": **Lista** (uma linha por carro), **Quadro** (colunas A sair, Em rota, No cliente e Finalizado) e **Calendário** (agendamentos por cliente no mês).
- O calendário traz a faixa "Sem agendamento" com as entregas de caixaria que ainda não têm data (clientes ESC ficam de fora).
- Os filtros de tipo (caixaria por padrão), pesquisa, situação e período valem nas três visões. As visões só mostram: status e agendamento continuam sendo alterados no pedido.

## 2026-11-27 — Digitação de pedidos nativa (Fase 2)

**Tipo:** melhoria

- A tela "Novo pedido" agora é nativa no app, sem o iframe do Streamlit.
- Geração de pedido com PDF no servidor, histórico em "Pedidos emitidos", clonagem pelo banco ou pelo JSON da rede e painel de limite por cliente.
- Nova tela "Importar planilhas" (clientes, produtos, limites e unidades) com backup automático do banco antes de gravar.
