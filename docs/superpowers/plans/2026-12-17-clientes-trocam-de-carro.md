# Clientes que trocam de carro na caixaria — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** mover sozinho, e avisar, o cliente (pedido JBS) que a JBS passou para outra Inst. Filial, e travar o que o faturamento (relatório e notas do Drive) confirmar.

**Architecture:** um módulo novo `server/trocasDeCarro.js` com um planejador puro (`planejarTrocas`) e um aplicador que reusa o caminho do "Atualizar o pedido" (clone → resumo semanal → Cargas → PDF, com backup e `pedidos_jbs_pendentes`). Quatro adaptadores transformam carteira, instruções, relatório de faturamento e notas em observações `{ pedidoJbs, instFilial, fonte }`.

**Tech Stack:** Node `node:sqlite`, Express (JS em `server/`), testes `node --test tests/*.test.ts`.

**Spec:** `docs/superpowers/specs/2026-12-17-clientes-trocam-de-carro-design.md`

## Global Constraints

- Só caixaria: categorias `CXS`, `CHQ`, `SPG` (`categoriaPermitidaCaixaria` em `server/emissorJbsMontagem.js`). Entrega sem `pedido_jbs`, ou com produto fora dessas categorias, nunca se move.
- Só pedidos em andamento (`clonesEmAndamento(db)` de `server/cadastroNosPedidos.js`).
- Entrega confirmada pelo faturamento fica travada: nenhuma fonte provisória a move.
- Nunca apagar pedido HAJAN que ficaria sem entregas: não faz a troca e avisa.
- O estado provisório só age quando a Inst. Filial observada **mudou** desde a última observação do mesmo pedido JBS (a 1ª vez só aprende), igual a `pedidoAtualizadoPelaJbs.js`, para não desfazer correção manual. Fonte confirmada (relatório, nota) age na hora.
- Aviso: `criarNotificacaoUmaVez(bancoNotificacoes(), chave, { titulo, mensagem, equipes: ['administracao','ti','logistica'], rota: 'pedidos-emitidos' })` como em `server/index.js` (~linha 989). Histórico: linhas em `pedidos_atualizados_jbs` (campo `'entrega movida'`).
- Arquivos CRLF; testes rodam com a cópia do banco: `mkdir -p data && cp /c/Users/Trabalho/Desktop/sistemas_Hajan/data/hajan.db data/ && npm test; rm -rf data`. Linha de base: **38 falhas** que já existiam.

## Review Focus

- Pedido JBS que aparece em duas Inst. Filiais na mesma leitura (instrução dividida): ambíguo, só aviso, nada se move.
- Rodar a mesma leitura duas vezes: a segunda não muda nada nem avisa de novo.
- Origem que ficaria vazia: não move, avisa.
- Falha ao refazer carga ou PDF de um dos dois pedidos: o pedido gravado fica em `pedidos_jbs_pendentes` e o aviso diz que falhou.
- Carteira provisória contradizendo o que o faturamento já confirmou: não move.

---

### Task 1: extrair a gravação do clone atualizado

**Files:**
- Modify: `server/atualizarPedidoJbs.js` (trecho final de `atualizarPedidoComMontado`: backup, `BEGIN IMMEDIATE`, UPDATE do payload, `atualizarSemana`, `sincronizar`, `regerar`, `pedidos_jbs_pendentes`, histórico)
- Test: `tests/atualizarPedidoJbs.test.ts` (já existente, deve continuar passando)

**Interfaces:**
- Produces: `export async function gravarClonesAtualizados(db, clones: Clone[], agir, { campo, de, para, agora }): Promise<{ resultado: string }>` — grava todos os clones numa só transação, refaz carga e PDF de cada um, marca/limpa `pedidos_jbs_pendentes`, e registra uma linha de histórico por clone com `resultado` `'atualizado'` ou `'erro: …'`.

- [ ] **Step 1:** Rodar `node --test tests/atualizarPedidoJbs.test.ts` e anotar que passa.
- [ ] **Step 2:** Extrair o trecho para `gravarClonesAtualizados` (um ou vários clones; `atualizarPedidoComMontado` passa `[clone]` e as trocas atuais viram uma linha por troca, como hoje). Sem mudar comportamento.
- [ ] **Step 3:** Rodar o mesmo teste de novo: continua passando.
- [ ] **Step 4:** Commit `refactor: grava clones atualizados num só lugar`.

### Task 2: tabelas e planejador puro

**Files:**
- Create: `server/trocasDeCarro.js`
- Test: `tests/trocasDeCarro.test.ts`

**Interfaces:**
- Produces:
  - `prepararTrocas(db): void` — cria `entregas_vistas (pedido_jbs TEXT PRIMARY KEY, inst_filial TEXT NOT NULL, visto_em TEXT NOT NULL)` e `entregas_confirmadas (pedido_jbs TEXT PRIMARY KEY, inst_filial TEXT NOT NULL, fonte TEXT NOT NULL, quando TEXT NOT NULL)`.
  - `type Observado = { pedidoJbs: string; instFilial: string; fonte: 'carteira' | 'instrucao' | 'relatorio' | 'nota' }`.
  - `planejarTrocas(clones, observados, { vistas: Map<string,string>, confirmadas: Map<string,string> }): Plano` onde `Plano = { trocas: Troca[], avisos: string[], aprender: Observado[], confirmar: Observado[] }` e `Troca = { pedidoJbs, instFilial, fonte, de: { numero, categoria }, para: { numero, categoria } | null }`.
  - Regras: ignora entrega sem `pedido_jbs` ou fora da caixaria; fonte provisória (`carteira`/`instrucao`) só gera troca se `vistas.get(p)` existe e difere de `instFilial` e `p` não está em `confirmadas`; fonte `relatorio`/`nota` gera troca se difere de `entrega.inst_filial` e vai para `confirmar`; pedido JBS observado em mais de uma Inst. Filial na mesma leitura não gera troca (vai em `avisos`); destino = clone em andamento da mesma sigla (`clone.unidade.split('-')[0].trim()`) com alguma entrega de `inst_filial` igual, senão `para: null`; origem com uma só entrega não gera troca (aviso).

- [ ] **Step 1: Testes (RED)** em `tests/trocasDeCarro.test.ts`, com clones montados à mão (dois pedidos `MZL`, Inst. Filial 737292 e 737477):
  - `'pedido JBS que mudou de Inst. Filial vira troca para o pedido da filial nova'`: assert `plano.trocas[0]` igual a `{ pedidoJbs:'68645472', instFilial:'737477', fonte:'instrucao', de:{numero:'3877',categoria:'CXS'}, para:{numero:'3881',categoria:'CXS'} }`.
  - `'primeira observação só aprende'`: `vistas` vazio → `trocas` vazio e `aprender` com o pedido.
  - `'sem pedido da filial nova, para é null'`.
  - `'confirmado não se move por fonte provisória'`.
  - `'relatório age sem histórico e entra em confirmar'`.
  - `'pedido JBS em duas Inst. Filiais na mesma leitura só avisa'`.
  - `'entrega sem pedido_jbs ou com produto PÇS nunca se move'`.
  - `'origem com uma só entrega não troca e avisa'`.
- [ ] **Step 2:** Rodar `node --test tests/trocasDeCarro.test.ts`: falha (módulo inexistente).
- [ ] **Step 3:** Implementar `prepararTrocas` e `planejarTrocas` em `server/trocasDeCarro.js` (função pura; `categoriaPermitidaCaixaria` e `categoriaDoClone` já existem em `server/emissorJbsMontagem.js` e `server/emissorIdentidade.js`).
- [ ] **Step 4:** Rodar o teste: passa.
- [ ] **Step 5:** Commit `feat: planejador de trocas de carro`.

### Task 3: aplicar e reconciliar

**Files:**
- Modify: `server/trocasDeCarro.js`
- Test: `tests/trocasDeCarro.test.ts`

**Interfaces:**
- Consumes: `gravarClonesAtualizados` (Task 1), `planejarTrocas`/`prepararTrocas` (Task 2), `clonesEmAndamento`.
- Produces:
  - `reconciliar(db, observados: Observado[], agir, { avisar, soltarSemDestino = false, agora }): Promise<Resultado[]>` com `Resultado = { pedidoJbs, de, para, situacao: 'movida' | 'aguardando' | 'travada' | 'erro', mensagem }`.
  - `avisar({ chave, titulo, mensagem })` é chamado uma vez por troca feita ou travada.
  - Mover = tirar a entrega do clone de origem e pôr no de destino com `inst_filial`, `instrucao`, `transportadora`, `placa` e `motorista` copiados de uma entrega que já estava no destino; grava os dois clones na mesma transação via `gravarClonesAtualizados` com `campo: 'entrega movida'`, `de: 'pedido 3877'`, `para: 'pedido 3881'`.
  - Com `para: null`: se `soltarSemDestino` é verdadeiro, só tira a entrega da origem (o lote gera o carro novo na mesma rodada) e é `'movida'`; senão é `'aguardando'` e **não** grava a observação em `entregas_vistas` (a troca continua detectável).
  - Depois de planejar: grava `entregas_vistas` de todo `aprender` (menos os `'aguardando'`) e `entregas_confirmadas` de todo `confirmar`.

- [ ] **Step 1: Testes (RED)** com banco em memória (`prepararAtualizacoesJbs`, tabela `emissor_pedidos_clonagem` e `agir` falso que anota as chamadas):
  - `'move a entrega, grava os dois pedidos e chama carga e PDF dos dois'`: assert dois UPDATEs, `agir.sincronizar` e `agir.regerar` chamados com os números 3877 e 3881, histórico `entrega movida`.
  - `'rodar a mesma observação duas vezes não muda nada'`: segunda chamada devolve `[]` e `avisar` não é chamado de novo.
  - `'sem destino e sem soltar fica aguardando e continua detectável'`.
  - `'sem destino com soltarSemDestino tira só da origem'`.
  - `'falha ao regerar um dos pedidos deixa pedidos_jbs_pendentes e situacao erro com a mensagem'`.
  - `'confirmado pelo relatório trava: observação de instrução contrária devolve travada e não move'`.
- [ ] **Step 2:** Rodar: falha.
- [ ] **Step 3:** Implementar `reconciliar` e o aplicador interno em `server/trocasDeCarro.js`.
- [ ] **Step 4:** Rodar: passa.
- [ ] **Step 5:** Commit `feat: aplica trocas de carro e avisa`.

### Task 4: adaptadores das quatro fontes

**Files:**
- Create: `server/trocasObservadores.js`
- Test: `tests/trocasObservadores.test.ts`

**Interfaces:**
- Consumes: formato de `instrucoesGuardadas(db)` (`{ chave, instFilial, pedidosJbs[] }`), `extrairPedidos` (`pedido.numero`, `pedido.representante_codigo`, `pedido.cargas[].inst_filial`), `lerRelatorio` (`{ pedido, filiais: Set }`), tabela `notas_drive` (`inst_filial`, `documento`, `situacao`, `emissao`) e `emissor_clientes` (`nome_formatado`, `cnpj`).
- Produces (todos devolvem `Observado[]`):
  - `observadosDasInstrucoes(instrucoes)` — um por (pedido JBS × `instFilial`), fonte `'instrucao'`; ignora `instFilial` vazio.
  - `observadosDaCarteira(pedidos)` — só pedidos do representante HAJAN (`representante_codigo === '1677169'`) e cargas com `inst_filial`, fonte `'carteira'`.
  - `observadosDoRelatorio(pedidosDoRelatorio)` — só pedidos com exatamente uma Inst. Filial, fonte `'relatorio'`.
  - `observadosDasNotas(db, clones)` — para cada entrega de clone em andamento com `pedido_jbs` e CNPJ no cadastro, procura em `notas_drive` as notas não canceladas desse CNPJ emitidas desde `data_pedido`; só gera observação se há exatamente uma `inst_filial` distinta; fonte `'nota'`.

- [ ] **Step 1: Testes (RED)**: um por adaptador com entradas pequenas; para as notas, dois casos: uma Inst. Filial só gera observação; duas Inst. Filiais distintas para o mesmo CNPJ não geram nada.
- [ ] **Step 2:** Rodar: falha.
- [ ] **Step 3:** Implementar os quatro adaptadores.
- [ ] **Step 4:** Rodar: passa.
- [ ] **Step 5:** Commit `feat: observadores de carteira, instrução, relatório e notas`.

### Task 5: ligar nos gatilhos

**Files:**
- Modify: `server/index.js` (`aoSincronizar` das instruções ~linha 981; `aposSincronizar` das notas ~linha 970)
- Modify: `server/conferenciaFaturamento.js` (`receberRelatorio` aceita `aposConferir?: (pedidos) => void | Promise<void>`) e as duas chamadas em `server/abatimentosGmailRoutes.js` e `server/conferenciaFaturamentoRoutes.js`
- Modify: `server/emissorJbs.js` (rota `POST /jbs/instrucao`, lote, ~linha 849)
- Test: `tests/trocasDeCarro.test.ts`

**Interfaces:**
- Consumes: `reconciliar`, os quatro observadores, `agentesReais(db)`, `criarNotificacaoUmaVez`.
- Produces: `export function avisoDeTroca(resultado): { chave, titulo, mensagem }` em `server/trocasDeCarro.js` — título `Pedido JBS 68645472 mudou de carro`, mensagem `Saiu do pedido 3877 e foi para o 3881 (carteira de 17/12). Os dois PDFs foram refeitos.`; para `travada`: `… já confirmado no faturamento no pedido 3877; a instrução nova foi ignorada`; para `aguardando`: `… vai para a Inst. Filial 737477, que ainda não tem pedido; muda quando o carro novo for gerado`.

- [ ] **Step 1: Teste (RED)** `'avisoDeTroca escreve o aviso de cada situação'` com as três mensagens acima.
- [ ] **Step 2:** Implementar `avisoDeTroca`; rodar: passa.
- [ ] **Step 3:** Em `aoSincronizar`, depois de `atualizarPedidosPelasInstrucoes`, chamar `reconciliar(gravarEmissor(), observadosDasInstrucoes(instrucoesGuardadas(...)), agentesReais(...), { avisar })`; em `aposSincronizar` das notas, `reconciliar` com `observadosDasNotas`. Erros só vão para `console.error`, como no bloco vizinho.
- [ ] **Step 4:** `receberRelatorio` chama `aposConferir(pedidos)` depois de gravar a conferência (dentro de try/catch que só loga); as duas rotas passam um `aposConferir` que roda `reconciliar` com `observadosDoRelatorio`.
- [ ] **Step 5:** No lote (`POST /jbs/instrucao`), antes de `montarTodasInstrucoes`, rodar `reconciliar` com `observadosDaCarteira(pedidos)` e `soltarSemDestino: true`, para que o pedido JBS solto da origem entre no carro novo gerado na mesma rodada; os avisos entram em `avisos` da resposta.
- [ ] **Step 6:** `npx tsc --noEmit -p .` limpo; `npm run build`; suíte completa com as **38** falhas de sempre.
- [ ] **Step 7:** Commit `feat: clientes trocam de carro sozinhos na caixaria` e abrir o PR para `acompanhamento`.

## Autoverificação

- Cobertura do desenho: mover pela carteira/instrução (Tasks 2, 3, 5), travar pelo faturamento e notas (Tasks 2, 3, 4, 5), aviso e histórico (Tasks 3, 5), só caixaria e sem apagar pedido (Task 2), cliente que some só avisa (nenhuma tarefa o move: sem observação nova, nada acontece).
- Tipos: `Observado`, `Troca`, `Plano`, `Resultado` e as funções `planejarTrocas`/`reconciliar`/`avisoDeTroca` têm o mesmo nome e forma em todas as tarefas.
