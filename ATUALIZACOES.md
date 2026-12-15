# Sistema HAJAN — Atualizações

Registro das alterações do sistema, uma entrada por atualização publicada. Entradas mais recentes no topo.

## 2026-12-15 — Janela do chamado de prorrogação mais organizada

**Tipo:** melhoria

- Cada nota mostra só as parcelas que existem: se o XML trouxe um vencimento, aparece um campo só. Para mais, use "+ Parcela" (até 3) e "Tirar parcela".
- Valor, vencimento e nova data ficam lado a lado, e o aviso "informe os dias" aparece uma vez por nota.

## 2026-12-15 — Um só e-mail para prorrogação e atraso, com o texto certo por tipo

**Tipo:** funcionalidade

- Em charque o botão continua "E-mail de prorrogação". Em caixaria e SPG o botão é o "E-mail de atraso", com o texto de caixaria.
- Os três tipos têm o "Abrir chamado", a lista "Prorrogações" e o aviso no sino quando respondem. O "Abrir no Gmail" do e-mail de atraso também fica registrado na lista, e a resposta com o número da nota no assunto gera o aviso.

## 2026-12-15 — Prorrogação: chamado, registro e aviso de resposta

**Tipo:** funcionalidade

- Nos pedidos de charque e SPG, o novo botão "Abrir chamado" abre a janela do segundo passo da prorrogação. Ela mostra uma tabela com as parcelas de cada nota (valor, vencimento, dias e a nova data) e um formulário por nota, que o sistema preenche a partir do modelo da planilha. O botão "Baixar formulário" gera um arquivo por nota, e "Abrir no Gmail" já deixa o e-mail do chamado escrito.
- Quando a nova data passa da virada do ano (por exemplo, 17 dias a partir de dezembro), o sistema cai no ano seguinte sozinho.
- Todo "Abrir no Gmail" (do primeiro e-mail e do chamado) fica registrado. Se o registro falhar, o Gmail abre do mesmo jeito e a janela avisa que não conseguiu registrar.
- Na tela do pedido aparece a lista "Prorrogações": cada pedido ou chamado com as notas, a situação (aguardando, respondida, cancelada) e a data. Quando o primeiro e-mail foi respondido e ainda não há chamado, a lista destaca "Respondido — abrir chamado". Sem prorrogação registrada, a lista não aparece.
- Quando alguém responde ao e-mail, o sistema avisa no sino. Se a resposta não chegar em 2 dias, o sino mostra um lembrete.
- Se a resposta chegou por outro caminho (telefone, por exemplo), use "Marcar como respondida" na lista. "Cancelar" tira do acompanhamento uma prorrogação que não vale mais.
- Como ligar o aviso automático: a administração cria uma senha de app na conta do Google que recebe as respostas (a conta precisa estar com a verificação em duas etapas ligada). No Railway, define `FRIBOI_GMAIL_USUARIO` (o endereço da caixa) e `FRIBOI_GMAIL_SENHA_APP` (a senha de app). Sem essas duas variáveis o aviso fica desligado e o resto funciona normal. Opcionalmente, `FRIBOI_GMAIL_REMETENTES` (endereços e/ou domínios separados por vírgula) limita as respostas aceitas a esses remetentes; é recomendado preencher com os domínios do fornecedor. A lista mostra "Aviso automático: desligado" ou "ligado, última verificação ...", com o erro, se houver.
- O modelo da planilha do formulário é enviado uma única vez, pela administração ou pela TI, no botão "Enviar modelo (.xlsx)" da janela do chamado. Enquanto não for enviado, o formulário não é gerado.
- O sistema só lê a caixa: não envia, não apaga e não move nenhum e-mail. Ele olha as mensagens dos últimos 30 dias; respostas mais antigas que isso não são vistas, e nesse caso use "Marcar como respondida".

## 2026-12-15 — E-mail de prorrogação também nos pedidos SPG

**Tipo:** melhoria

- O botão "E-mail de prorrogação" agora aparece também na tela dos pedidos SPG, não só nos de charque. O texto do e-mail mostra o tipo do pedido (SPG) e o campo "Unidade do pedido" continua editável.

## 2026-12-15 — Segurança: segunda fase

**Tipo:** segurança

- Quem deixa o sistema fechado ou minimizado por 2 horas sai sozinho e precisa entrar de novo. Uma tela deixada aberta que continua atualizando sozinha conta como em uso: a sessão dela não expira. A detecção de inatividade real (ninguém mexendo na tela) fica para uma fase futura.
- As sessões agora ficam guardadas no servidor, não mais só no navegador. Isso permite encerrá-las quando for preciso.
- Novo botão "Sair dos outros aparelhos": a pessoa encerra as outras sessões abertas da própria conta e mantém a atual.
- A administração pode encerrar as sessões de uma conta pela tela de Usuários, com o botão "Encerrar sessões".
- Desativar uma conta ou redefinir a senha dela encerra as sessões abertas na mesma hora.
- Quem entra com uma senha fraca (de antes da regra de 10 caracteres) vê só a tela "Sua senha é fraca. Crie uma nova para continuar." e precisa trocar a senha antes de usar o sistema. Isso vale para as contas das equipes e também para o login do escritório.
- Depois desta atualização todos entram de novo uma única vez, porque as sessões antigas deixam de valer.
- Novo ajuste opcional `FRIBOI_SESSAO_OCIOSA_HORAS`: tempo, em horas, sem uso até a sessão expirar. Use um número simples (por exemplo `2` ou `0.5`). O padrão é 2; valor inválido é ignorado, com um aviso no registro do servidor.
- Se alguém ficar sem conseguir entrar, no banco do sistema: `DELETE FROM sessoes;` (encerra todas as sessões) e `DELETE FROM tentativas_login;` (libera os bloqueios de login).

## 2026-12-15 — Segurança: primeira fase

**Tipo:** segurança

- O Registro de atividade passa a mostrar o endereço (IP) real de quem acessa, e não mais o do servidor intermediário.
- O bloqueio de tentativas de login erradas agora é gravado no banco: reiniciar o sistema não libera quem estava bloqueado, e quem erra a senha cinco vezes espera 15 minutos.
- Senhas novas precisam ter no mínimo 10 caracteres. As senhas antigas continuam valendo; a exigência vale quando a pessoa trocar ou criar uma senha. As telas de senha avisam o mínimo.
- O sistema passa a enviar cabeçalhos de segurança aos navegadores (proteção contra abrir o sistema dentro de outro site, conexão sempre segura quando está na internet, entre outros). Nesta fase só há observação: nada fica bloqueado e nenhuma tela muda.

## 2026-12-10 — Sugestões de carga passam para a guia Vendas

**Tipo:** ajuste

- As sugestões de carga saíram de Cargas e agora ficam em Vendas → Sugestões de carga. Quem acessa é quem acessa Vendas (vendas, administração e TI); a logística deixa de ver essa tela.

## 2026-12-10 — Cargas: sugestões a partir dos pedidos em MTZ

**Tipo:** novidade

- Em Cargas → Sugestões, os pedidos do PDF "PEDIDOS HAJAN" que ainda estão em "28 - MTZ" são cruzados com o estoque das unidades: o que fecha caminhão (16 t) ou carreta (28 t), de qual unidade, e o que falta. Cada quilo do estoque é contado uma vez só, começando pelo embarque mais próximo. É só sugestão: nenhum pedido é criado ou alterado.
- O PDF entra sozinho pelo mesmo script do Gmail do estoque (preencher `REMETENTE_PEDIDOS`; ver `docs/estoque-gmail.md`) ou pelo botão Enviar PDF.

## Cargas: calendário redesenhado (dezembro de 2026)

- Cada dia do mês escreve o nome dos clientes que chegam nele (até 4; o resto aparece como “+ N clientes”), com o total de entregas e uma barra do que já foi concluído. Uma marca âmbar no cartão indica “precisa de data” e uma vermelha, “chega depois do agendado”. O calendário ocupa a largura da tela.
- Qualquer cliente ainda não entregue pode ser arrastado para outro dia, não só os que exigem agendamento, para acompanhar onde o carro está. A data ajustada pode ser removida no pedido.
- Ao clicar num dia, o painel ao lado (no celular, abaixo) lista todas as entregas dele por hora, com cliente, cidade, pedido e situação. Clicar numa linha abre o pedido.
- A faixa “A agendar” virou uma aba do painel, agrupada pelo dia de entrega previsto. Dali, e das linhas do dia, o cliente continua sendo arrastado para outro dia.
- Uma legenda de uma frase explica a tela; o selo “Rota” saiu (a origem da previsão aparece ao passar o mouse na hora).

## 2026-12-09 — Cargas: previsão de chegada pelo Google Maps

**Tipo:** melhoria

- A previsão de chegada passa a partir da **hora em que a nota fiscal foi emitida**, da cidade da unidade de carregamento e do tempo de viagem do Google Maps (com trânsito). O motorista anda no máximo 600 km por dia (depois descansa 11 horas); a descarga só acontece das 08:00 às 18:00 em dia útil, então quem chega à noite ou no fim de semana espera a próxima manhã útil. Uma espera de 11 horas ou mais conta como descanso.
- Os cartões do calendário cuja previsão veio do Google mostram o selo "Maps". Charque, SPG e pedidos sem nota faturada continuam com o cálculo anterior.
- Para ativar, o servidor precisa da chave em `FRIBOI_GOOGLE_MAPS_KEY` (Routes API do Google, com faturação ativa). O teto de consultas por dia é `FRIBOI_GOOGLE_MAPS_TETO_DIA` (padrão 200). Sem a chave, nada muda. O administrador vê o estado em `/api/previsao-maps/situacao` e recalcula um carro com `POST /api/previsao-maps/<pedido>/recalcular`.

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
