# Agendamento de clientes: lista, aviso e arrastar no calendário — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Só os 11 clientes da lista exigem agendamento (caixaria, charque e SPG); a Logística é avisada no sino quando chega pedido deles; no calendário de Cargas o card deles se arrasta para mudar a data, e as paradas seguintes acompanham.

**Architecture:** Uma função pura `exigeAgendamento(tipo, nome)` em `src/cargas/agendamento.ts` (sem imports, para o servidor Node 26 importar o mesmo `.ts` que o app). O servidor ganha o aviso (no ponto de importação) e o campo `late` por entrega na previsão. O calendário usa a data agendada para posicionar o card e `patchDelivery` (fila offline existente) para gravar o arraste; as paradas seguintes se movem porque a previsão do servidor já parte da âncora.

**Tech Stack:** React + Vite + TypeScript estrito, Dexie, Node 26 (`node:sqlite`), testes `node --test tests/*.test.ts`, CSS puro (`src/cargas.css`).

**Spec:** `docs/superpowers/specs/2026-12-09-agendamento-clientes-design.md`

## Global Constraints

- Tipos que exigem agendamento: `CXS`, `CHQ`, `SPG`. `PCS` fica de fora. ESC (`isEscClient`) nunca exige.
- Clientes: Mar Vermelho, Supercop, RAB, Rede Mais, JL Medeiros, Supershow, Cerealista, Ágil, Mirassol, CD Show de Preço, SBC Atacadista. Casamento por **palavras inteiras**, sem acento, sem pontuação, sem diferenciar maiúscula. JL Medeiros vale também como "J L MEDEIROS".
- Aviso: uma notificação por pedido **novo**, `equipes: ['logistica']`, `rota: 'cargas'`; sem repetir em reimportação/revisão. Título ≤ 160 caracteres.
- Data de agendamento sempre `AAAA-MM-DD`. Só os clientes da lista se arrastam. Sem biblioteca de arrastar nova; sem arrastar por toque (vale o campo de data do pedido).
- Lógica pura fica testada em `tests/`; imports com extensão `.ts` nos módulos puros.
- Não mexer na previsão a partir do local de saída (projeto separado).
- Baseline: 7 arquivos de teste de servidor (api, base, carteira, clones, importar, instrucoesRecebidas, pedidos) já falham por falta de `data/hajan.db`; o critério é que **só esses** falhem.
- Git: `export PATH="$PATH:/c/Users/Trabalho/AppData/Local/Programs/MinGit/cmd:/c/Program Files/GitHub CLI"`; worktree `C:\Users\Trabalho\HAJAN-git\cargas-visoes`, branch `feat/agendamento-clientes`. Não fazer merge nem push sem o usuário pedir.

## Review Focus

- Nome real com variação: "R A B DA SILVA LTDA" casa RAB; "SERRABOI COMERCIO" **não** casa; "SHOW" ou "SUPER" soltos não casam; "ÁGIL DIST ALIMENTOS SÃO GONÇALO" casa (Task 1).
- Entrada vazia, `null`, "ESC ..." ou pedido `PCS`: nunca exige agendamento (Task 1).
- Pedido antigo ou já resolvido não gera aviso (data de entrega passada, todas as entregas já agendadas ou finalizadas); reimportação não repete; falha ao criar a notificação não derruba a importação (Task 3).
- Arrastar para o mesmo dia, entrega finalizada, ou soltar fora de um dia: nada é gravado (Task 4/5).
- `late` só aparece em parada com agendamento próprio, nunca na primeira parada, e some quando a sequência cumpre a data (Task 2).
- Logo após arrastar offline a previsão antiga (`eta`) fica velha: o card vai para o dia novo e não mostra a hora antiga (Task 4).

---

### Task 1: Regra pura `exigeAgendamento`

**Files:**
- Create: `src/cargas/agendamento.ts`
- Test: `tests/agendamento.test.ts`

**Interfaces:**
- Produces: `export function exigeAgendamento(tipo: string, nomeDoCliente: string | null | undefined): boolean` — sem nenhum import (o servidor a importa direto).

- [ ] **Step 1: Escrever o teste que falha** em `tests/agendamento.test.ts`, com asserções (use `assert.equal(..., true/false)`):
  - `true` para `('CXS', 'R A B DA SILVA LTDA')`, `('CXS', 'ÁGIL DIST ALIMENTOS SÃO GONÇALO')`, `('CHQ', 'CENTRAL DE DISTRIBUICAO SHOW DE PREÇO LTDA')`, `('CXS', 'COM. ATACADISTA SBC')`, `('SPG', 'SUPERCOP ATACADO (N (Ag)/R-W/)')`, `('CXS', 'MAR VERMELHO ATACADISTA ALIMENTOS')`, `('CXS', 'CENTRAL DIST. REDE MAIS')`, `('CXS', 'CEREALISTA QUEIROZ CD')`, `('SPG', 'MIRASSOL ATACADO')`, `('CXS', 'SUPERSHOW ATACADISTA')`, `('CXS', 'J L MEDEIROS COMERCIO')`, `('CXS', 'JL MEDEIROS')`.
  - `false` para `('CHQ', 'SERRABOI COMERCIO DE CARNES E LATICINIOS LTDA')`, `('CXS', 'SHOW ALIMENTOS')`, `('CXS', 'ESC CAMPINA')`, `('PCS', 'SUPERSHOW ATACADISTA')`, `('CXS', '')`, `('CXS', null)`, `('CXS', undefined)`, `('CXS', 'VAREJISTA B. PREÇO')`.
- [ ] **Step 2: Rodar e ver falhar**: `node --test tests/agendamento.test.ts`. Expected: FAIL (módulo não existe).
- [ ] **Step 3: Implementar `exigeAgendamento`** em `src/cargas/agendamento.ts`. Normalizar o nome (NFD sem acento, maiúscula, tudo que não é letra/número vira espaço, espaços colapsados) e procurar cada apelido como **sequência de palavras inteiras** (compare pelo nome cercado de espaços). Apelidos: `MAR VERMELHO`, `SUPERCOP`, `RAB`, `R A B`, `REDE MAIS`, `JL MEDEIROS`, `J L MEDEIROS`, `SUPERSHOW`, `CEREALISTA`, `AGIL`, `MIRASSOL`, `SHOW DE PRECO`, `SBC`. Tipos: só `CXS`/`CHQ`/`SPG`; nome ESC (`/^ESC(\s|$)/`) → `false`. Exportar a lista de apelidos como constante nomeada no mesmo arquivo (uma só fonte).
- [ ] **Step 4: Rodar e ver passar**: `node --test tests/agendamento.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit**: `git add src/cargas/agendamento.ts tests/agendamento.test.ts && git commit -m "feat: regra dos clientes que exigem agendamento"`.

---

### Task 2: Servidor informa `late` por entrega

**Files:**
- Modify: `server/estimates.js` (`estimateDeliveries`, `withEstimates`), `src/types.ts` (interface `Delivery`, junto de `eta?`)
- Test: `tests/estimativaAgendada.test.ts`

**Interfaces:**
- Produces: cada item de `estimateDeliveries(order, settings)` e cada entrega devolvida por `withEstimates` passa a ter `late: boolean`; `Delivery.late?: boolean` em `src/types.ts`.
- Regra: `late` é `true` só quando a entrega tem `scheduledAt` próprio, não é a primeira parada, e o relógio calculado pela sequência (antes de ser trocado pela âncora) cai num **dia depois** de `scheduledAt`. O `eta` continua ancorado em `scheduledAt` (o agendamento não é reescrito).

- [ ] **Step 1: Escrever o teste que falha** em `tests/estimativaAgendada.test.ts`. Antes de importar `../server/estimates.js`, definir `process.env.FRIBOI_DB` e `FRIBOI_BACKUP_DIR` para uma pasta temporária (`fs.mkdtempSync`), importar `../server/store.js` e chamar `initStore()`. Passar `settings` explícito `{ speedKmh: 60, stopMinutes: 60 }`. Pedido `deliveryDate: '2026-12-10'` com paradas Natal/RN, Mossoró/RN, Fortaleza/CE (todas `scheduledAt: null` a menos que dito). Casos:
  - Mossoró com `scheduledAt: '2026-12-12'`: `late` é `false` em todas, e o `eta` de Fortaleza (seq 3) fica no dia `2026-12-12` ou depois (acompanha a âncora).
  - Mossoró com `scheduledAt: '2026-12-10'` e Natal com `scheduledAt: '2026-12-12'`: Mossoró tem `late === true` (a sequência a faz chegar em 12/12 ou depois) e seu `eta` continua `2026-12-10T08:00`.
  - A primeira parada com `scheduledAt` nunca é `late`; paradas sem `scheduledAt` têm `late === false`.
- [ ] **Step 2: Rodar e ver falhar**: `node --test tests/estimativaAgendada.test.ts`. Expected: FAIL (`late` indefinido).
- [ ] **Step 3: Implementar** em `estimateDeliveries`: guardar o relógio natural de cada parada antes de aplicar `anchor`; `late = anchor !== null && index > 0 && diaDe(natural) > diaDe(anchor)` (comparar `AAAA-MM-DD`). Incluir `late` em todos os ramos de retorno (primeira parada e sem data: `false`; sem previsão de pedido: `late: false`). `withEstimates` copia `late` para a entrega. Acrescentar `late?: boolean` a `Delivery` em `src/types.ts`.
- [ ] **Step 4: Rodar e ver passar**: `node --test tests/estimativaAgendada.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit**: `git add server/estimates.js src/types.ts tests/estimativaAgendada.test.ts && git commit -m "feat: previsão informa quando o carro chega depois do agendado"`.

---

### Task 3: Aviso para a Logística quando chega pedido de cliente agendável

**Files:**
- Create: `server/avisoAgendamento.js`
- Modify: `server/importer.js:103` (único chamador de `upsertOrder`)
- Test: `tests/avisoAgendamento.test.ts`

**Interfaces:**
- Consumes: `exigeAgendamento` (Task 1), importado como `../src/cargas/agendamento.ts`; `criarNotificacao(db, { titulo, mensagem, equipes, rota })` de `server/notificacoes.js`; `bancoNotificacoes()` de `server/notificacoesRoutes.js`.
- Produces: `export function avisarAgendamento(pedido, { hoje, criar }): boolean` — `pedido` com `type`, `number`, `deliveryDate`, `deliveries[{ name, scheduledAt, status }]`; `hoje` `AAAA-MM-DD`; `criar(dados)` cria a notificação. Retorna `true` se criou. Também `export function tituloDoAviso(pedido, nomes: string[]): string`.
- Regras: só tipos `CXS`/`CHQ`/`SPG`; só entregas com `exigeAgendamento`, sem `scheduledAt` e não finalizadas (`entregue`/`recusado`); sem entregas assim ou `deliveryDate` anterior a `hoje` (ou ausente): não cria. Título: `Pedido <número> (caixaria|charque|SPG): agendar <nomes>`; até 2 nomes → "A e B"; mais → "A, B +N"; cortado em 160. A mensagem lista todos os nomes, um por linha. `equipes: ['logistica']`, `rota: 'cargas'`.

- [ ] **Step 1: Escrever o teste que falha** em `tests/avisoAgendamento.test.ts`, com `criar` falso que guarda as chamadas:
  - pedido `CXS` nº 4821, data de entrega futura, entregas `SUPERSHOW ATACADISTA` e `MIRASSOL ATACADO` → `true`; um aviso com título `Pedido 4821 (caixaria): agendar SUPERSHOW ATACADISTA e MIRASSOL ATACADO`, `equipes` `['logistica']`, `rota` `'cargas'`.
  - 4 clientes da lista → título termina em `+2`; título nunca passa de 160 caracteres.
  - pedido `PCS`; pedido sem cliente da lista; todos já com `scheduledAt`; todos `entregue`; `deliveryDate` ontem; `deliveryDate` nula → `false` e `criar` não é chamado.
  - `criar` que lança erro: `avisarAgendamento` não propaga (retorna `false`).
- [ ] **Step 2: Rodar e ver falhar**: `node --test tests/avisoAgendamento.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar `avisarAgendamento` e `tituloDoAviso`** em `server/avisoAgendamento.js`, com `try/catch` que registra `console.error('aviso de agendamento:', erro)` e devolve `false`.
- [ ] **Step 4: Ligar na importação** em `server/importer.js`: depois de `upsertOrder`, quando `result.action === 'created'`, chamar `avisarAgendamento(parsed, { hoje: <hoje AAAA-MM-DD local>, criar: (d) => criarNotificacao(bancoNotificacoes(), d) })`. Reimportação (`'updated'`) e `'superseded'` não chamam. Se importar `notificacoesRoutes.js` no importer criar ciclo de módulos, trocar por `import` dinâmico dentro da chamada e registrar a decisão no ledger.
- [ ] **Step 5: Verificar** `node --test tests/avisoAgendamento.test.ts` (Expected: PASS) e que o servidor carrega: `FRIBOI_DB=<pasta temporária>/t.db FRIBOI_BACKUP_DIR=<pasta temporária>/b node -e "import('./server/importer.js').then(()=>process.exit(0))"` sem erro.
- [ ] **Step 6: Commit**: `git add server/avisoAgendamento.js server/importer.js tests/avisoAgendamento.test.ts && git commit -m "feat: avisa a logística de pedido novo com cliente de agendamento"`.

---

### Task 4: Dados do calendário usam a regra e o agendamento

**Files:**
- Modify: `src/cargas/calendario.ts`
- Test: `tests/cargasCalendario.test.ts` (ajustar os casos existentes e acrescentar os novos)

**Interfaces:**
- Consumes: `exigeAgendamento` (Task 1); `Delivery.late` (Task 2).
- Produces: `ItemAgenda` ganha `tipo: OrderType`, `agendavel: boolean` (cliente da lista e entrega não finalizada), `agendado: boolean` (tem `scheduledAt`), `atrasado: boolean` (`late === true`). Novas funções: `export function alvoDoArraste(item: ItemAgenda, diaDestino: string): string | null` (devolve `diaDestino` se `item.agendavel` e `diaDestino !== item.dia`, senão `null`).
- Mudanças de comportamento: `entregasPrevistas` posiciona no dia de `scheduledAt` quando existe; senão no dia do `eta`; a `hora` só é usada se o dia do `eta` for igual ao dia posicionado (previsão velha não aparece num dia novo). `semAgendamento` passa a considerar os tipos `CXS`/`CHQ`/`SPG` e só `exigeAgendamento` (não mais "qualquer não ESC"), continua excluindo entregas já agendadas e finalizadas.

- [ ] **Step 1: Escrever os testes que falham** em `tests/cargasCalendario.test.ts` (usar `pedido()`/`entrega()` de `tests/fixturasCargas.ts`):
  - entrega com `scheduledAt: '2026-12-12'` e `eta: '2026-12-10T09:15'` aparece em `2026-12-12` com `hora === null` e `agendado === true`.
  - entrega com `scheduledAt` e `eta` no mesmo dia mantém a hora.
  - `semAgendamento` inclui uma entrega `SUPERSHOW ATACADISTA` de pedido `CHQ` e uma de `SPG`; **exclui** um cliente fora da lista de `CXS` (ex.: `CLIENTE QUALQUER`) e um `ESC`.
  - `agendavel` é `false` para entrega `entregue` do cliente da lista.
  - `alvoDoArraste`: dia diferente → o dia; mesmo dia → `null`; item não agendável → `null`.
  - ajustar os testes antigos de `semAgendamento` que usavam um cliente comum para usarem um cliente da lista.
- [ ] **Step 2: Rodar e ver falhar**: `node --test tests/cargasCalendario.test.ts`. Expected: FAIL nos casos novos.
- [ ] **Step 3: Implementar** as mudanças descritas em `src/cargas/calendario.ts`; a função de montar o item (`itemDe`) recebe o pedido e a entrega e preenche `tipo`, `agendavel`, `agendado`, `atrasado`.
- [ ] **Step 4: Rodar e ver passar**: `node --test tests/cargasCalendario.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit**: `git add src/cargas/calendario.ts tests/cargasCalendario.test.ts && git commit -m "feat: calendário posiciona pelo agendamento e só lista clientes da lista"`.

---

### Task 5: Arrastar, selos e faixa no calendário

**Files:**
- Modify: `src/screens/cargas/CarrosCalendario.tsx`, `src/cargas.css`
- Consumes: `alvoDoArraste`, `ItemAgenda` (Task 4); `patchDelivery(order, seq, { scheduledAt })` de `src/sync.ts`.

**Interfaces:**
- Consumes: os campos novos de `ItemAgenda`; a faixa ganha o título "A agendar neste mês (N)" e o texto vazio "Nenhum cliente a agendar neste mês."
- Comportamento: card com `agendavel` tem `draggable`; ao arrastar guarda `orderId` e `seq` em `dataTransfer` (tipo `application/x-hajan-entrega`); cada célula de dia aceita soltar (`onDragOver` com `preventDefault` só quando há arraste de entrega), destaca a célula (`.alvo`) e, ao soltar, chama `alvoDoArraste` e, se houver dia, `patchDelivery` com o `Order` achado em `carros` por `orderId`. Cards da faixa "A agendar" também se arrastam. Selo "agendar" no card agendável sem data; selo "agendado" quando `agendado`; selo vermelho "chega depois do agendado" quando `atrasado`. Cards não agendáveis não são arrastáveis e não têm selo. Cada card agendável tem `aria-describedby` apontando para um texto oculto: "Arraste para outro dia ou abra o pedido para informar a data." Foco/Enter continua abrindo o pedido (caminho do teclado).

- [ ] **Step 1: Implementar** o componente conforme acima, reaproveitando `ListaRecolhivel`; extrair o card arrastável se `CarrosCalendario.tsx` passar de ~250 linhas. Estilos `.cargas-selo`, `.cargas-selo.atraso` (vermelho), `.cargas-dia.alvo` em `src/cargas.css`, no padrão das classes `.cargas-*` existentes.
- [ ] **Step 2: Verificar tipos e build**: `npx tsc --noEmit` e `npm run build`. Expected: sem erros.
- [ ] **Step 3: Verificar no navegador** com Playwright usando IndexedDB semeado (como nas verificações anteriores): subir `npm run dev`, semear um pedido `CXS` com cliente `SUPERSHOW ATACADISTA` sem data e outro cliente comum; confirmar: só o do Supershow tem selo "agendar" e é arrastável; arrastar para outro dia muda o card de dia e grava `scheduledAt` no registro do pedido em `db.orders`; soltar no mesmo dia não grava; o cliente comum não arrasta. Expected: cada ponto confere (anotar no ledger).
- [ ] **Step 4: Commit**: `git add src/screens/cargas/CarrosCalendario.tsx src/cargas.css && git commit -m "feat: arrastar clientes de agendamento no calendário de cargas"`.

---

### Task 6: Campo de data nos pedidos, aviso de atualizações e verificação final

**Files:**
- Modify: `src/screens/OrderDetail.tsx:284`, `ATUALIZACOES.md`

- [ ] **Step 1: Ajustar a condição do campo de data** em `src/screens/OrderDetail.tsx`: mostrar `ScheduleField` quando `isSchedulable(delivery.name) && (isCaixaria || exigeAgendamento(order.type, delivery.name))` (nenhum cliente que já tem o campo o perde; charque e SPG dos clientes da lista passam a ter).
- [ ] **Step 2: Entrada em `ATUALIZACOES.md`** no estilo das anteriores: clientes que exigem agendamento, aviso no sino, arrastar no calendário, alerta "chega depois do agendado".
- [ ] **Step 3: Suíte completa**: `npm test`. Expected: apenas os 7 arquivos de servidor do baseline falham (api, base, carteira, clones, importar, instrucoesRecebidas, pedidos); todos os demais passam, incluindo os 4 novos/alterados desta feature. `npx tsc --noEmit` e `npm run build` sem erros.
- [ ] **Step 4: Atualizar o grafo**: `graphify update .`.
- [ ] **Step 5: Commit**: `git add src/screens/OrderDetail.tsx ATUALIZACOES.md && git commit -m "feat: campo de agendamento para clientes da lista em charque e SPG"`.
