# Ordem de entrega por cidade (Montagem PÇS) — desenho curto

## Por quê
Montar a ordem das paradas de uma carga PÇS hoje é arrastar à mão ou usar "Ordenar pelo histórico"
(posição média da loja em cargas antigas; loja nova vai para o fim). O usuário quer que o sistema
proponha a ordem a partir do **local de saída da carga** — a unidade JBS de onde o caminhão sai
(ex.: RED = Redenção/PA) — e da lógica de deslocamento do caminhão, e continuar podendo mexer à mão.

## Metas
- Um botão na etapa 3 ("Ordem de entrega") que ordena as paradas por cidade, partindo da cidade
  da unidade escolhida no campo **Rota** da carga (RED, TCM, ATO…).
- Funciona para cidade e loja que nunca apareceram no histórico.
- A ordem continua editável (arrastar / setas) depois de ordenar.

## Fora do escopo (por enquanto)
- Endereço de cada loja e ordem por rua dentro da cidade (fica para depois; o desenho deve deixar
  fácil trocar "coordenada da cidade" por "coordenada do endereço").
- Distância por estrada, API de mapas, custo de frete.

## Antiobjetivos
- Inventar posição de cidade: coordenada só vem da lista oficial de municípios do IBGE.
- Inventar a cidade de uma unidade: ela vem do cadastro de unidades.
- Desfazer sozinho uma ordem que o usuário ajustou à mão.

## Jeitos considerados
- **A. Distância a partir da saída (escolhido).** Coordenada de cada município; parte da cidade da
  unidade e vai sempre para a cidade de entrega mais próxima ainda não visitada (vizinho mais
  próximo, linha reta). Para quem vem do Pará, a primeira parada é a cidade de entrega mais perto
  da unidade; daí segue de vizinha em vizinha.
- B. Posição típica da cidade no histórico: não precisa de mapa, mas cidade nova vai para o fim e a
  saída não entra na conta.
- C. Sequência de cidades cadastrada por rota: fiel ao costume, mas trabalho inicial e manutenção.

Escolhido A pelo usuário, com o ajuste: a saída é a unidade da carga, não Natal fixo.

## O que existe hoje e é usado
- A carga já tem o campo `rota` (etapa 1), com a sigla da unidade (TCM, ATO, RED, MRB, ITB, AFT,
  ANF, LIF… nos pedidos PÇS).
- O cadastro de unidades (`cad_unidades`) já tem sigla, nome, **cidade** e **UF** — hoje cidade e UF
  estão vazias em todas as unidades.

## Como fica
- **Cidade da unidade:** vem de `cad_unidades.cidade` / `uf` da sigla da rota. As unidades usadas em
  PÇS precisam ter cidade e UF preenchidas no cadastro (o usuário confere; posso preencher as que o
  nome da unidade já diz, para ele revisar).
- **Coordenadas:** tabela de municípios do IBGE (código, nome, UF, latitude, longitude) guardada no
  projeto; nome comparado sem acento e sem maiúscula, sempre junto com a UF.
- **Ordenação** (função pura, testada):
  1. Agrupa as paradas por cidade/UF.
  2. Ponto de partida = coordenada da cidade da unidade.
  3. Próxima cidade = a de entrega mais próxima (haversine) do ponto atual entre as que faltam;
     repete.
  4. Dentro de cada cidade, ordem do histórico (posição média; sem histórico no fim, mantendo a
     ordem em que estavam).
  5. Cidade de entrega sem coordenada: vai para o fim, na ordem em que estava, e a tela avisa quais.
- **Sem saída conhecida** (rota vazia, sigla fora do cadastro, unidade sem cidade, ou cidade não
  achada): o botão não reordena e diz o que falta (ex.: "Cadastre a cidade da unidade RED").
- **Botão** "Ordenar por distância (saída RED – Redenção/PA)", ao lado de "Ordenar pelo histórico".
  Só age quando clicado; arrastar continua igual.

## Decisões minhas (pode corrigir)
- É botão, não automático a cada loja posta na carga — para não desfazer ajuste manual.
- Paradas de escritório ("ESC …", "SEM DESTINO") ficam no fim.
- O botão "Ordenar pelo histórico" continua existindo.
- Sem saída conhecida, não chuto Natal: o botão avisa o que cadastrar.

## Para quem constrói decidir
- Formato e recorte da tabela de municípios (todo o Brasil é ~5.570 linhas; pode ficar no servidor).
- Texto exato dos avisos.
