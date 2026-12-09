# Previsão de chegada pelo Google Maps, a partir da emissão da nota — desenho

Data: 2026-12-09. Status: aguardando aprovação. Depende do PR #91 (campo `late` em `server/estimates.js`); esta branch parte dele.

## Intenção e por quê

Hoje a previsão começa às 08:00 do dia de entrega, no primeiro cliente, sem a viagem desde a fábrica, e usa velocidade média fixa. A Logística quer saber **quando o carro chega de verdade**: o carro sai na hora em que a nota fiscal é emitida, da cidade da unidade de carregamento, e leva o tempo que o Google Maps calcula pela rota. Quem usa: a equipe de Logística, no calendário e nas telas de Cargas, que já mostram a previsão (`eta`).

## Metas

- Calcular, por carro, a hora de chegada em cada parada: saída = **menor emissão (com hora) entre as notas do pedido**; origem = cidade da unidade; trechos pelo Google Maps com trânsito.
- Guardar o resultado no banco (uma consulta por carro, sem repetir) e usar na previsão que o servidor já devolve.
- Funcionar sem a chave ou com erro do Google: a previsão atual continua valendo.
- Mostrar de onde veio a previsão de cada carro (Google ou estimativa) e dar ao administrador um jeito de recalcular um carro.

## Não-metas e anti-metas

- Não mexer no agendamento por cliente nem no arrastar do PR #91 (a âncora `scheduledAt` continua mandando).
- Não cobrir carros sem nota faturada: charque, SPG e parte da caixaria ficam com o cálculo atual.
- Não modelar caminhão (sem restrição de peso, sem descanso do motorista, sem pedágio).
- Anti-meta: gastar sem controle. Nenhuma situação pode gerar consultas em laço ou repetidas (a mesma rota não é consultada duas vezes sem mudança nos dados).
- Anti-meta: a chave do Google nunca vai para o código, para o app no navegador, nem para o repositório.
- Não enviar ao Google nada além de cidades/UF das paradas e da unidade, e a hora de saída. Nada de nomes de clientes, números de pedido ou notas.

## Decisões do usuário

- A API consultada é o Google Maps.
- O carro sai **na hora em que a nota é emitida** (a hora vem das notas do Drive, `notas_drive.emissao`).
- Abordagem **A**: uma consulta por carro com as paradas na ordem, resultado salvo no banco, calculado em segundo plano.
- Regras: (1) a viagem não para à noite; (2) a descarga só acontece das 08:00 às 18:00, com o tempo de parada já configurado (`stopMinutes`); (3) pedido sem nota faturada mantém o cálculo atual.
- A cidade de cada unidade já está no banco, dentro do campo `nome` de `cad_unidades` (`ATO` = Araguaína, `MZL` = Mozarlândia etc.).

## Atualização: regras de trabalho dos caminhoneiros (decidido depois da aprovação)

Substitui a regra 1 ("a viagem não pára à noite") e acrescenta a de fim de semana: o motorista anda no máximo **600 km por dia**; ao completar, descansa **11 horas** (como na Lei 13.103) e segue, e um trecho longo é cortado no ponto dos 600 km. A descarga só acontece em **dia útil**, das 08:00 às 18:00: chegada no sábado ou domingo espera a segunda às 08:00 (todos os clientes recebem só em dia útil). Uma espera de 11 horas ou mais conta como descanso. Agendamento marcado pela equipe continua valendo, mesmo num sábado. A pausa de 30 minutos a cada 5h30 não foi incluída. O Google devolve também a distância de cada trecho (mesma consulta); resultados guardados antes disso são recalculados. Feriados ficam de fora por enquanto.

## Restrições

- O servidor é Node 26 com `node:sqlite`; a previsão (`estimateDeliveries`, `server/estimates.js`) é **síncrona** e roda na leitura de pedidos. Por isso a consulta ao Google é feita antes, em segundo plano, e a previsão só lê o resultado salvo.
- Notas de um pedido: `notasDoPedido({ casamentos, instFiliais })` em `server/driveNotas.js` devolve as notas com `emissao` ISO com fuso. O faturamento do ERP (`billing`) só tem o dia, então não serve para a hora.
- Cobertura real hoje: 229 de 254 pedidos de caixaria desde novembro têm faturamento; charque e SPG, nenhum. Alguns pedidos têm datas incoerentes (embarque depois da entrega): emissão muito distante do pedido deve ser ignorada.
- 34 unidades; 24 têm o nome casando com uma única cidade na tabela `server/data/municipios.json`. Ambíguas: Campo Grande (MS/AL), Pedra Preta (MT/RN), Redenção (PA/CE). Sem casamento por sufixo no nome: Casa de Tábua, Colíder II, Porto Velho I, Rio Branco II, Desossa - Lins. Dez rotas dos pedidos não são unidade (PRE, AGB, LIN, GCE, MTZ, CGS, RN, PB, GPE e um texto de erro): sem origem, sem consulta.
- O Google Routes API (`computeRoutes`) aceita pontos intermediários (até 25) e `departureTime` **no futuro** para considerar trânsito; não existe modo caminhão no cálculo por tempo de carro. A consulta é paga por requisição e exige faturação ativa e chave de API na conta de vocês.

## Abordagens consideradas

- **A. Uma consulta por carro, com trânsito da hora de saída, salva no banco (escolhida).** Usa a hora da nota, poucas consultas, resultado reutilizado.
- **B. Trecho a trecho, cidade a cidade.** Mais consultas, sem hora de saída. Descartada.
- **C. Google só para atualizar a tabela de distâncias.** Mais barata, mas o tempo continua sendo distância ÷ velocidade, sem a hora da nota. Descartada.

## Desenho

### Origem e saída

Origem: a unidade do pedido (`order.route` = sigla em `cad_unidades`), com cidade/UF do cadastro. Preencher `cidade` e `uf` em `cad_unidades` para as 34 unidades (as dúvidas acima ficam para o usuário confirmar) em vez de adivinhar a cada previsão. Saída: a menor `emissao` entre as notas do pedido, no fuso do Brasil, desde que esteja dentro de uma janela razoável do embarque/entrega do pedido; fora disso, o pedido segue com o cálculo atual.

### Consulta e guarda do resultado

Um módulo de servidor chama o Google com origem, paradas na ordem de `seq` (cidade, UF), destino = última parada, `TRAFFIC_AWARE` e a hora de saída; pede só a duração de cada trecho. Se a saída já passou (a nota é de ontem), o Google não aceita hora no passado: usar a mesma hora e dia da semana da próxima ocorrência para obter o trânsito típico, e registrar isso como a base do cálculo. O resultado vai para uma tabela nova, uma linha por pedido, com a assinatura do que foi consultado (origem, lista de cidades, hora de saída); se a assinatura mudar (paradas alteradas, nova nota), o resultado velho é ignorado e o carro é recalculado.

### Disparo e custo

Em segundo plano: quando chegam notas de um pedido sem resultado válido, e a cada ciclo de importação das notas. Limites obrigatórios: uma consulta por carro por mudança, teto diário configurável de consultas, e parar de consultar (com aviso no registro do servidor) ao receber erro de cota ou de chave. Rota de administrador para recalcular um carro e para ver o estado (chave configurada, consultas de hoje, último erro).

### Uso na previsão

Com resultado válido, `estimateDeliveries` parte da hora de emissão e soma a duração de cada trecho sem parar à noite; ao chegar fora de 08:00–18:00 espera a próxima 08:00 (como `clampToWindow` hoje) e só então soma `stopMinutes` para sair rumo à próxima parada. O agendamento próprio (`scheduledAt`) continua ancorando a parada e alimentando o campo `late`. Sem resultado válido, vale o cálculo atual, sem mudança.

### Transparência

Cada entrega devolve de onde veio a previsão (`origem: 'maps' | 'estimativa'`) para a tela poder mostrar. Mudança visual mínima: um selo discreto no card ou na linha de detalhe do pedido.

## Minhas decisões (a confirmar)

1. Saída do carro = a **menor** emissão entre as notas do pedido (um carro, uma saída), não a emissão de cada nota.
2. Para saída no passado, uso o trânsito típico da mesma hora e dia da semana futuros.
3. Origem sem cidade conhecida, ou pedido sem nota, ou fora da janela de datas: cálculo atual.
4. Teto diário de consultas e parada em erro de cota/chave, para controlar custo.
5. Variável de ambiente para a chave (`FRIBOI_GOOGLE_MAPS_KEY`) e para o teto; nunca no repositório.

## Deixado para quem constrói

- Formato exato da tabela, da assinatura e dos nomes de rota.
- Divisão em mais de uma consulta quando o carro passar do limite de paradas do Google.
- Casamento de nomes de unidade com sufixo (II, I, "Desossa - Lins") e o preenchimento de `cidade`/`uf` para as 34 unidades, com as dúvidas listadas acima levadas ao usuário.
- Detalhes do selo na tela, seguindo os estilos de `cargas.css`.
- Como testar sem chamar o Google (cliente de rede trocável nos testes).
