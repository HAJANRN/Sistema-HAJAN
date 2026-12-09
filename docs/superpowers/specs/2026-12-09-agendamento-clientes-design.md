# Agendamento de clientes: lista, aviso e arrastar no calendário — desenho

Data: 2026-12-09. Status: aguardando aprovação.

## Intenção e por quê

Alguns clientes só recebem em data marcada. Hoje o sistema trata como "agendável" qualquer cliente que não seja ESC, e só a caixaria tem o campo de data. A equipe da Logística é quem combina a data com o cliente e a registra. Ela precisa (1) saber, sem procurar, quando chega um pedido desses clientes; (2) ver e mudar as datas direto no calendário de Cargas.

Quem usa: equipe de Logística (e Administração/TI, que veem tudo).

## Clientes que exigem agendamento

Em caixaria (`CXS`), charque (`CHQ`) e SPG: Mar Vermelho, Supercop, RAB, Rede Mais, JL Medeiros, Supershow, Cerealista, Ágil, Mirassol, CD Show de Preço e SBC Atacadista. Com osso (`PCS`) fica de fora.

Os nomes nos pedidos variam (exemplos reais: "R A B DA SILVA LTDA" para RAB, "ÁGIL DIST ALIMENTOS SÃO GONÇALO", "CENTRAL DIST. SHOW DE PREÇO", "CENTRAL DIST. REDE MAIS", "COM. ATACADISTA SBC"). O reconhecimento compara o nome sem acento, sem pontuação e sem diferenciar maiúscula, por **palavras inteiras** (RAB não pode casar com "SERRABOI"). JL Medeiros não aparece em nenhum pedido hoje; reconhecer "JL MEDEIROS" e "J L MEDEIROS".

## Metas

- **Aviso:** quando um pedido novo traz ao menos uma entrega desses clientes, a Logística recebe uma notificação no sino, uma por pedido.
- **Selo e faixa:** no calendário e na faixa "Sem agendamento", só esses clientes contam como "a agendar".
- **Arrastar:** o card de um desses clientes pode ser arrastado para outro dia; soltar grava a data de agendamento. As **paradas seguintes do mesmo carro acompanham** (decisão do usuário).
- **Alerta:** card com "chega depois do agendado" quando o carro não consegue cumprir o agendamento.

## Não-metas e anti-metas

- Não calcular previsão a partir do local de saída da fábrica (tempo de trânsito): é um projeto separado, logo depois deste.
- Não criar tela para editar a lista de clientes (a lista fica no código; decisão do usuário).
- Não arrastar cards de clientes fora da lista, nem de ESC. Não haver arrastar no celular/toque: ali vale o campo de data do pedido.
- Não repetir o aviso na reimportação do mesmo PDF nem em nova revisão do pedido.
- Anti-meta: reescrever em silêncio um agendamento que a equipe já combinou com o cliente.

## Restrições

- Pedidos entram por um ponto só no servidor: `upsertOrder` (`server/store.js`), usado pela importação local e pelo envio do agente do escritório (`/api/sincronia`). O aviso dispara ali. A ação que ele devolve diz se o pedido é novo.
- Notificações existem (`criarNotificacao(db, { titulo, mensagem, equipes, rota })` em `server/notificacoes.js`; sino em `src/screens/Notificacoes.tsx`) mas nenhuma regra as cria hoje. `equipes: ['logistica']` e `rota: 'cargas'`; Administração e TI veem todas. O título aceita 160 caracteres.
- O app funciona offline: alterações de data vão pela fila de saída (`src/sync.ts`) e o servidor as aceita (`PATCH` com `scheduledAt`, formato AAAA-MM-DD). A previsão (`eta`) é calculada no servidor (`server/estimates.js`): a data agendada ancora aquela entrega e as seguintes.
- A lista de clientes precisa ter **uma só fonte** usada pelo servidor (JS) e pelo app (TS). O servidor roda em Node 26.
- Visões e regras já existentes (`src/cargas/`, `src/screens/cargas/`) seguem o mesmo padrão: lógica pura testada em `tests/`.

## Abordagens consideradas

- **Lista de clientes:** (A) fixa no código; (B) editável em Cadastros base. **Escolhida: A** pelo usuário (11 nomes conhecidos; B dá tabela nova e cache offline; dá para passar a B depois).
- **Arrastar:** arrastar nativo do navegador, sem biblioteca, mais o campo de data que já existe no pedido para teclado e toque. A alternativa seria uma biblioteca de arrastar com toque. Escolha minha.
- **Aviso:** disparar no `upsertOrder` ao criar o pedido, em vez de varrer os pedidos periodicamente. Escolha minha.

## Desenho

### Regra de agendamento

Uma função pura `exigeAgendamento(tipo, nomeDoCliente)` decide pela lista. Ela substitui `isSchedulable` em tudo que for "a agendar": faixa "Sem agendamento", selo, aviso e arrastar. O campo de data do pedido (`ScheduleField`) continua aparecendo para qualquer cliente não ESC da caixaria, como hoje, e passa a aparecer também para os clientes da lista em charque e SPG.

### Aviso

No `upsertOrder`, quando o pedido é novo e tem entregas de clientes da lista (tipos `CXS`, `CHQ`, `SPG`) ainda sem `scheduledAt`, criar uma notificação. Título no formato "Pedido 4821 (caixaria): agendar Supershow e Mirassol"; com muitos clientes, cortar em "+N". Pedido que já existia não gera aviso, e uma nova revisão também não.

### Calendário

- Posição do card: o dia da data agendada, se houver; senão o dia da previsão de chegada (`eta`).
- Cards de clientes da lista sem data mostram o selo "agendar". Os dessa lista são arrastáveis; mostrar um destaque ao passar por cima do dia de destino.
- Os cards da faixa "Sem agendamento" também se arrastam: é o caminho principal para dar data a um cliente que ainda não tem. A faixa passa a listar só os clientes da lista (hoje lista qualquer cliente não ESC da caixaria).
- Soltar num dia grava `scheduledAt` pela fila de saída e atualiza o card na hora. As paradas seguintes mudam de dia quando o servidor devolve a previsão recalculada.

### Paradas seguintes e conflitos

As seguintes acompanham a parada movida (a previsão delas é recalculada a partir da âncora, como o servidor já faz). Se uma parada seguinte tem agendamento próprio, ele **não é reescrito**. O servidor passa a informar, por entrega, quando a chegada calculada pela sequência cairia num dia depois do agendamento (campo novo, por exemplo `late`), e o card mostra o alerta vermelho "chega depois do agendado". O mesmo alerta vale quando se move uma parada para antes de o carro passar pela anterior.

## Minhas decisões (marcadas como minhas, a confirmar)

1. Ficam arrastáveis só os clientes da lista, e não os outros clientes da caixaria que hoje já têm o campo de data.
2. O campo de data do pedido não perde nenhum cliente que já tem.
3. Um aviso por pedido novo, só para a equipe Logística.
4. Sem confirmação ao soltar o card em dia passado ou fim de semana.
5. Arrastar nativo, sem biblioteca; sem arrastar em toque.

## Deixado para quem constrói

- Formato e local do arquivo único da lista (por exemplo JSON lido pelos dois lados) e nomes das funções.
- Como o `upsertOrder` informa que o pedido é novo, e o tratamento de pedidos antigos quando a regra entrar no ar (não gerar enxurrada de avisos).
- Detalhes visuais do selo, do destaque do dia de destino e do alerta, seguindo os estilos de `cargas.css`.
- Acessibilidade do arrastar (rótulos e o caminho alternativo pelo pedido).
