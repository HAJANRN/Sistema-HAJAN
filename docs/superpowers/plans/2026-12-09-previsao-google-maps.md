# Previsão de chegada pelo Google Maps — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Calcular a hora de chegada de cada parada a partir da hora de emissão da nota fiscal, da cidade da unidade de carregamento e do tempo de trecho do Google Maps, guardando o resultado no banco e usando-o na previsão que o servidor já devolve.

**Architecture:** Em segundo plano o servidor acha a saída do carro (menor emissão das notas do pedido), consulta o Google Routes uma vez por carro e guarda os tempos de trecho numa tabela. A previsão (`estimateDeliveries`, síncrona) só lê o que está guardado; sem resultado válido, usa o cálculo atual. Cada módulo novo recebe suas dependências (banco, `fetch`, relógio) por parâmetro para testar sem rede.

**Tech Stack:** Node 26 (`node:sqlite`, `fetch`), `server/*.js` em ESM, testes `node --test tests/*.test.ts`, TypeScript no app.

**Spec:** `docs/superpowers/specs/2026-12-09-previsao-google-maps-design.md`. Esta branch parte do PR #91 (`late` em `server/estimates.js`).

## Global Constraints

- Chave do Google só em variável de ambiente: `FRIBOI_GOOGLE_MAPS_KEY`. Teto diário de consultas: `FRIBOI_GOOGLE_MAPS_TETO_DIA` (padrão 200). Nunca no código, no app ou em logs.
- Ao Google vão só cidade/UF das paradas e da unidade e a hora de saída. Nada de nome de cliente, número de pedido ou nota.
- Saída = **menor** `emissao` entre as notas do pedido (situação `autorizada`), dentro de 3 dias do embarque ou da entrega do pedido; senão sem saída (cálculo atual).
- Viagem contínua (não para à noite); a chegada fora de 08:00–18:00 espera a próxima 08:00; depois soma-se `stopMinutes`. `scheduledAt` continua ancorando a parada e alimentando `late`.
- Hora de saída no passado: usar a mesma hora e dia da semana da próxima ocorrência futura (trânsito típico).
- Sem chave, erro do Google, resultado ausente ou assinatura diferente: previsão atual, sem exceção para quem chama. Erro de cota/chave (HTTP 403/429) pára novas consultas até o servidor reiniciar ou o administrador recalcular.
- Rotas novas são de administrador (`/api/previsao-maps`, fora de `AREAS_COMUNS` em `server/equipes.js`).
- Baseline: 7 arquivos de teste de servidor (api, base, carteira, clones, importar, instrucoesRecebidas, pedidos) falham por falta de `data/hajan.db`; só eles podem falhar.
- Git: `export PATH="$PATH:/c/Users/Trabalho/AppData/Local/Programs/MinGit/cmd:/c/Program Files/GitHub CLI"`; worktree `C:\Users\Trabalho\HAJAN-git\cargas-visoes`, branch `feat/previsao-maps`. Sem push/merge sem o usuário pedir. Arquivos do repositório usam CRLF: ao editar por script, normalize `\r\n` e devolva como estava.

## Review Focus

- Nunca consultar o Google duas vezes pela mesma rota sem mudança nos dados, nem acima do teto diário (Task 4).
- Pedido com notas canceladas, emissão distante do embarque/entrega ou sem nenhuma nota: sem saída, cálculo atual (Task 2).
- Hora de saída no passado vira o mesmo dia da semana e hora no futuro; nunca manda passado ao Google (Task 3).
- Carro com mais de 25 paradas é dividido em consultas encadeadas, sem perder trecho (Task 3).
- Erro do Google ou chave ausente nunca derruba a leitura de pedidos nem a importação (Tasks 4 e 5).
- Chegada de madrugada espera 08:00; chegada às 18:30 vai para as 08:00 do dia seguinte; parada agendada continua ancorada (Task 5).
- Unidade de sigla ambígua ou sem cidade: sem origem, sem consulta (Task 1).

---

### Task 1: Cidade e UF das unidades

**Files:**
- Create: `server/origemUnidade.js`
- Test: `tests/origemUnidade.test.ts`

**Interfaces:**
- Consumes: `server/data/municipios.json` (chaves `NOME NORMALIZADO|UF`), `resolve`/`cityKey` de `server/estimates.js` (`resolve(city, uf)` devolve `{ point, uf }` ou `null`).
- Produces: `export function origemDaUnidade(sigla: string, nome: string): { cidade: string; uf: string } | null` e `export function preencherOrigemDasUnidades(db): number` (preenche `cidade`/`uf` em `cad_unidades` onde estão vazios e devolve quantas atualizou; nunca sobrescreve valor já preenchido).
- Regra: tira do nome o sufixo " - XXX", algarismos romanos finais (` I`, ` II`) e o prefixo "Desossa - "; procura o município; UF única → usa; ambígua → usa a UF de `UF_DAS_UNIDADES_AMBIGUAS` por sigla: `RED: 'PA'`, `CPG: 'MS'`, `CGR: 'MS'`, `PDP: 'MT'` (marcadas no código como "a confirmar com o usuário"); sem casamento → `null`.

- [ ] **Step 1: Teste que falha** em `tests/origemUnidade.test.ts`: `origemDaUnidade('ATO','ARAGUAINA')` → `{cidade:'ARAGUAINA',uf:'TO'}`; `('MRB','MARABÁ')` → PA; `('RED','REDENÇÃO')` → PA; `('CGR','CAMPO GRANDE - CGR')` → MS; `('PVH','PORTO VELHO I')` → RO; `('RBR','RIO BRANCO II')` → AC; `('CLR','COLÍDER II')` → MT; `('LIF','Desossa - Lins')` → SP; `('XXX','NOME QUE NAO EXISTE')` → `null`. E com um `DatabaseSync(':memory:')` com tabela `cad_unidades(sigla, nome, cidade, uf)` e duas linhas (uma vazia, uma já com `cidade='X'`, `uf='Y'`): `preencherOrigemDasUnidades` devolve 1 e a linha preenchida fica intacta.
- [ ] **Step 2: Rodar e ver falhar**: `node --test tests/origemUnidade.test.ts`. Expected: FAIL (módulo inexistente).
- [ ] **Step 3: Implementar** as duas funções. `preencherOrigemDasUnidades` usa `UPDATE ... WHERE (cidade IS NULL OR cidade = '')`.
- [ ] **Step 4: Rodar e ver passar** o mesmo comando. Expected: PASS. Se um dos municípios acima não existir em `municipios.json`, ajustar o teste ao nome real e registrar no ledger.
- [ ] **Step 5: Commit**: `git add server/origemUnidade.js tests/origemUnidade.test.ts && git commit -m "feat: cidade e UF das unidades de carregamento"`.

---

### Task 2: Saída do carro pela emissão das notas

**Files:**
- Create: `server/saidaDoCarro.js`
- Test: `tests/saidaDoCarro.test.ts`

**Interfaces:**
- Produces: `export function saidaDoCarro(notas: Array<{ emissao: string | null; situacao: string | null }>, pedido: { shipDate: string | null; deliveryDate: string | null }): string | null` — devolve `AAAA-MM-DDTHH:MM` na hora local do servidor (`TZ=America/Sao_Paulo`), ou `null`.
- Regra: só notas com `situacao === 'autorizada'` e `emissao` válida (ISO com fuso, como `2026-12-02T00:25:35-04:00`); descartar as que ficam a mais de 3 dias de `shipDate` e de `deliveryDate` (qualquer das duas que exista; sem nenhuma, `null`); escolher a menor emissão restante; formatar na hora local.

- [ ] **Step 1: Teste que falha**: (a) duas notas autorizadas no embarque → a mais cedo, formatada local; (b) nota `cancelada` ignorada; (c) nota a 10 dias do embarque e da entrega ignorada; (d) lista vazia, só canceladas, `emissao` nula/inválida → `null`; (e) pedido sem `shipDate` e `deliveryDate` → `null`. Rodar o teste com `process.env.TZ = 'America/Sao_Paulo'` definido no topo do arquivo e emissão `...-04:00` equivalente à hora local esperada (o teste escolhe o instante e compara com a formatação local do mesmo instante).
- [ ] **Step 2: Rodar e ver falhar**: `node --test tests/saidaDoCarro.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar `saidaDoCarro`** em `server/saidaDoCarro.js`.
- [ ] **Step 4: Rodar e ver passar**: mesmo comando. Expected: PASS.
- [ ] **Step 5: Commit**: `git add server/saidaDoCarro.js tests/saidaDoCarro.test.ts && git commit -m "feat: saída do carro pela emissão das notas"`.

---

### Task 3: Cliente do Google Routes

**Files:**
- Create: `server/googleRotas.js`
- Test: `tests/googleRotas.test.ts`

**Interfaces:**
- Produces:
  - `export class ErroGoogle extends Error { status: number; fatal: boolean }` — `fatal` verdadeiro para HTTP 400/401/403/429 (chave, cota, pedido inválido).
  - `export function saidaFutura(saida: string, agora: Date): Date` — `saida` é `AAAA-MM-DDTHH:MM` local; se for passada, soma 7 dias até ficar depois de `agora` (mesmo dia da semana e hora).
  - `export async function temposDosTrechos({ origem, paradas, saida }: { origem: Ponto; paradas: Ponto[]; saida: string }, { chave, buscar = fetch, agora = () => new Date() }): Promise<number[]>` — `Ponto = { cidade: string; uf: string }`; devolve a duração em segundos de cada trecho (`paradas.length` números: origem→1ª, 1ª→2ª…).
- Chamada: `POST https://routes.googleapis.com/directions/v2:computeRoutes`, cabeçalhos `X-Goog-Api-Key` e `X-Goog-FieldMask: routes.legs.duration`, corpo `origin`/`destination`/`intermediates` como `{ address: "<Cidade>, <UF>, Brasil" }`, `travelMode: 'DRIVE'`, `routingPreference: 'TRAFFIC_AWARE'`, `departureTime` ISO UTC de `saidaFutura`. Duração vem como texto `"1234s"`. Mais de 25 intermediários: dividir em consultas encadeadas (o último ponto de uma é a origem da seguinte; cada consulta com a hora de saída avançada pela soma dos tempos acumulados mais nada de parada).

- [ ] **Step 1: Teste que falha** com `buscar` falso que guarda o pedido e devolve `{ routes: [{ legs: [{ duration: '600s' }, { duration: '1800s' }] }] }`: (a) duas paradas → `[600, 1800]`; o corpo enviado tem o endereço `"Natal, RN, Brasil"`, `TRAFFIC_AWARE`, o cabeçalho com a chave e **nenhum** nome de cliente; (b) `saidaFutura('2026-12-02T00:25', new Date('2026-12-09T12:00:00-03:00'))` devolve o instante equivalente a `2026-12-16T00:25` local (mesma quarta-feira e hora, na próxima semana); uma saída já futura volta igual; (c) HTTP 403 e 429 lançam `ErroGoogle` com `fatal === true`; HTTP 500 lança com `fatal === false`; (d) 30 paradas geram 2 chamadas e 30 durações, com a segunda chamada partindo da 25ª parada; (e) sem `chave` lança `ErroGoogle` fatal sem chamar `buscar`.
- [ ] **Step 2: Rodar e ver falhar**: `node --test tests/googleRotas.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar** as três exportações em `server/googleRotas.js` (sem logar a chave nem o corpo da resposta de erro além do status e da mensagem do Google).
- [ ] **Step 4: Rodar e ver passar**: mesmo comando. Expected: PASS.
- [ ] **Step 5: Commit**: `git add server/googleRotas.js tests/googleRotas.test.ts && git commit -m "feat: cliente do Google Routes para tempo de trecho"`.

---

### Task 4: Guarda do resultado, serviço em segundo plano e rotas de administrador

**Files:**
- Create: `server/previsaoMaps.js`, `server/previsaoMapsRoutes.js`
- Modify: `server/index.js` (montar `/api/previsao-maps`; `iniciarNotasDrive({ aposSincronizar })` passa a chamar também o recálculo), `server/equipes.js` só se precisar confirmar que `/previsao-maps` é de administrador
- Test: `tests/previsaoMaps.test.ts`

**Interfaces:**
- Consumes: `origemDaUnidade`/`preencherOrigemDasUnidades` (Task 1), `saidaDoCarro` (Task 2), `temposDosTrechos`/`ErroGoogle` (Task 3), `notasDoPedido` de `server/driveNotas.js`, `gravar()` de `server/emissorBanco.js`.
- Produces:
  - `export function prepararPrevisaoMaps(db): void` — tabelas `previsao_maps(order_id TEXT PRIMARY KEY, assinatura TEXT NOT NULL, saida TEXT NOT NULL, trechos TEXT NOT NULL, calculada_em TEXT NOT NULL)` e `previsao_maps_uso(dia TEXT PRIMARY KEY, consultas INTEGER NOT NULL, ultimo_erro TEXT)`.
  - `export function assinaturaDoPedido(origem: Ponto, paradas: Ponto[]): string` — texto estável com cidade/UF normalizados (sem acento, maiúscula) da origem e das paradas na ordem de `seq`.
  - `export function lerPrevisaoMaps(db, orderId: string, assinatura: string): { saida: string; trechos: number[] } | null` — `null` se não existe ou a assinatura é outra.
  - `export async function calcularPedido(pedido, deps): Promise<'calculado' | 'atual' | 'sem-saida' | 'sem-origem' | 'teto' | 'parado' | 'erro'>` — `pedido` com `id`, `route`, `shipDate`, `deliveryDate`, `deliveries[{ seq, city, uf }]` e as notas já resolvidas pelo chamador via `deps.notasDoPedido(pedido)`; `deps = { db, chave, buscar, agora, notasDoPedido, origemDaSigla, teto }`. Só consulta se: há chave, não está `parado`, há origem e saída, o resultado guardado é de outra assinatura ou de outra saída, e o uso do dia está abaixo de `teto`. Soma 1 ao uso do dia a cada consulta feita. Erro `fatal` coloca o serviço em `parado` e grava `ultimo_erro`; erro não fatal devolve `'erro'` sem parar.
  - `export async function recalcularPendentes(deps, { janelaDias = 14 }): Promise<{ calculados: number; ignorados: number }>` — percorre os pedidos de caixaria recentes que têm nota e chama `calcularPedido`; nunca lança.
  - `export function situacaoPrevisaoMaps(db, deps): { chaveConfigurada: boolean; consultasHoje: number; teto: number; parado: boolean; ultimoErro: string | null }`.
  - Rotas (`previsaoMapsRoutes.js`, `express.Router`): `GET /situacao` e `POST /:orderId/recalcular` (apaga o resultado guardado do pedido, ignora o teto de **um** carro, chama `calcularPedido`, devolve o estado).
- Montagem: `iniciarNotasDrive({ aposSincronizar: () => { refreshAutoFields(); void recalcularPendentes(<deps reais>); } })` em `server/index.js`; no início do servidor chamar `prepararPrevisaoMaps(gravar())` e `preencherOrigemDasUnidades(gravar())`.

- [ ] **Step 1: Testes que falham** em `tests/previsaoMaps.test.ts` com `DatabaseSync(':memory:')`, `buscar` falso (conta chamadas) e `agora` fixo. Casos:
  - pedido com origem, saída e paradas: primeira chamada devolve `'calculado'`, grava a linha, uso do dia = 1; segunda chamada idêntica devolve `'atual'` e **não** chama `buscar`.
  - paradas diferentes (nova assinatura) → recalcula; saída diferente → recalcula.
  - `lerPrevisaoMaps` com assinatura diferente → `null`.
  - sem chave → `'erro'` e zero chamadas a `buscar`.
  - `buscar` com 403 (fatal) → `'erro'` e o serviço passa a `parado`: a chamada seguinte devolve `'parado'` sem chamar `buscar`, e `situacaoPrevisaoMaps().ultimoErro` fica preenchido.
  - teto 1: segundo pedido distinto no mesmo dia → `'teto'`, `buscar` chamado uma vez só.
  - notas sem saída válida → `'sem-saida'`; unidade desconhecida → `'sem-origem'`.
  - `recalcularPendentes` com um `buscar` que lança erro não propaga a exceção.
  - nenhum corpo enviado ao `buscar` contém o número do pedido nem nome de cliente.
- [ ] **Step 2: Rodar e ver falhar**: `node --test tests/previsaoMaps.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar** `server/previsaoMaps.js` conforme as interfaces; `server/previsaoMapsRoutes.js` com as duas rotas; ligar em `server/index.js`.
- [ ] **Step 4: Rodar e ver passar**: mesmo comando. Expected: PASS. Verificar que o servidor carrega: `FRIBOI_DB=<temp>/t.db FRIBOI_BACKUP_DIR=<temp>/b node -e "import('./server/previsaoMapsRoutes.js').then(()=>process.exit(0))"` sem erro, e que as rotas novas exigem administrador (conferir em `server/equipes.js` que `/previsao-maps` não está em `AREAS_COMUNS`).
- [ ] **Step 5: Commit**: `git add server/previsaoMaps.js server/previsaoMapsRoutes.js server/index.js tests/previsaoMaps.test.ts && git commit -m "feat: previsão pelo Google Maps guardada no banco e calculada em segundo plano"`.

---

### Task 5: Previsão usa o resultado guardado

**Files:**
- Modify: `server/estimates.js` (`estimateDeliveries`, `withEstimates`), `src/types.ts` (`Delivery`)
- Test: `tests/estimativaMaps.test.ts`

**Interfaces:**
- Consumes: `lerPrevisaoMaps`, `assinaturaDoPedido` (Task 4) e `origemDaUnidade` (Task 1) por `withEstimates`; `estimateDeliveries(order, settings, maps = null)` recebe `maps: { saida: string; trechos: number[] } | null` por parâmetro (fica testável sem banco).
- Produces: cada item de `estimateDeliveries` e cada entrega de `withEstimates` ganha `origemPrevisao: 'maps' | 'estimativa'`; `Delivery.origemPrevisao?: 'maps' | 'estimativa'` em `src/types.ts`.
- Regra com `maps` e `trechos.length === deliveries.length`: relógio inicial = `maps.saida`; para cada parada em ordem de `seq`: `clock = clampToWindow(clock + trechos[i] segundos [+ stopMinutes se i > 0])`. Sem a soma de parada na primeira parada (o carro acabou de sair). `scheduledAt` ancora como hoje (`clock = anchor`), e `late` usa a chegada natural contra a âncora (herdado do PR #91). Com `maps` ausente ou de tamanho diferente: cálculo atual, `origemPrevisao: 'estimativa'`.
- `withEstimates` obtém `maps` de `lerPrevisaoMaps(gravar(), order.id, assinatura)` com a origem de `origemDaUnidade(order.route, <nome da unidade>)`; qualquer erro (banco, origem) → `maps = null`. A leitura é só consulta ao banco.

- [ ] **Step 1: Testes que falham** em `tests/estimativaMaps.test.ts` (mesmo preparo de banco/env de `tests/estimativaAgendada.test.ts`), `settings = { speedKmh: 60, stopMinutes: 60 }`, pedido com 3 paradas:
  - saída `2026-12-10T06:00`, trechos `[3600, 7200, 3600]` → etas `2026-12-10T08:00` (07:00 espera 08:00), `2026-12-10T11:00` (08:00 + 60 min de parada + 2 h de trecho), `2026-12-10T13:00`; todas `origemPrevisao === 'maps'`.
  - chegada às 18:30 vai para `08:00` do dia seguinte.
  - saída de madrugada `2026-12-10T00:30` com trecho `[21600]` (06:30) → `2026-12-10T08:00`.
  - parada com `scheduledAt` fica ancorada nas 08:00 do dia e `late` aparece quando a chegada natural cai em dia depois.
  - `maps` com tamanho errado → `origemPrevisao === 'estimativa'` e etas iguais às do cálculo atual para o mesmo pedido.
  - `withEstimates` sem nenhuma linha guardada → `origemPrevisao === 'estimativa'` em todas.
- [ ] **Step 2: Rodar e ver falhar**: `node --test tests/estimativaMaps.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar** o ramo `maps` em `estimateDeliveries` e a leitura protegida em `withEstimates`; acrescentar o campo em `src/types.ts`.
- [ ] **Step 4: Rodar e ver passar**: `node --test tests/estimativaMaps.test.ts tests/estimativaAgendada.test.ts`. Expected: PASS nos dois (nenhuma regressão do `late`).
- [ ] **Step 5: Commit**: `git add server/estimates.js src/types.ts tests/estimativaMaps.test.ts && git commit -m "feat: previsão parte da emissão da nota e do tempo do Google Maps"`.

---

### Task 6: Selo na tela, documentação e verificação final

**Files:**
- Modify: `src/cargas/calendario.ts` (`ItemAgenda` + `itemDe`), `src/screens/cargas/CarrosCalendario.tsx`, `src/cargas.css`, `ATUALIZACOES.md`
- Test: `tests/cargasCalendario.test.ts`

**Interfaces:**
- Consumes: `Delivery.origemPrevisao` (Task 5).
- Produces: `ItemAgenda.viaMaps: boolean` (`entrega.origemPrevisao === 'maps'`); selo `Maps` discreto (classe `.cargas-selo.maps`) no card quando `viaMaps`.

- [ ] **Step 1: Teste que falha** em `tests/cargasCalendario.test.ts`: entrega com `origemPrevisao: 'maps'` gera item com `viaMaps === true`; sem o campo ou `'estimativa'` → `false`.
- [ ] **Step 2: Rodar e ver falhar**: `node --test tests/cargasCalendario.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar** o campo em `ItemAgenda`, o selo no card (com `title="Previsão pelo Google Maps a partir da emissão da nota"`) e o estilo `.cargas-selo.maps` em `src/cargas.css`.
- [ ] **Step 4: Entrada em `ATUALIZACOES.md`** no estilo das anteriores: previsão pelo Google Maps a partir da emissão da nota, como configurar `FRIBOI_GOOGLE_MAPS_KEY` e `FRIBOI_GOOGLE_MAPS_TETO_DIA`, que sem chave nada muda, e que charque, SPG e pedidos sem nota seguem com o cálculo anterior.
- [ ] **Step 5: Verificação final**: `npm test` — Expected: só os 7 arquivos do baseline falham; `npx tsc --noEmit` e `npm run build` sem erro. Rodar `graphify update .`.
- [ ] **Step 6: Commit**: `git add src/cargas/calendario.ts src/screens/cargas/CarrosCalendario.tsx src/cargas.css ATUALIZACOES.md tests/cargasCalendario.test.ts && git commit -m "feat: selo de previsão pelo Google Maps e documentação"`.
