# Cargas: visões em lista, quadro e calendário — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adicionar à aba Cargas três visões novas (Lista, Quadro, Calendário) para acompanhar muitos carros de caixaria ao mesmo tempo e os agendamentos por cliente.

**Architecture:** Regras de negócio em módulos puros de `src/cargas/` (situação do carro, filtros, grade do calendário), testados com `node --test`. Uma tela contêiner `CargasVisoes` lê `db.orders` (Dexie) uma vez, aplica os filtros e entrega os pedidos à visão escolhida. Somente leitura; clicar num item abre o pedido pelo `abrirPedido` já existente no `App`.

**Tech Stack:** React + Vite + TypeScript estrito, Dexie (`useLiveQuery`), CSS puro (`src/*.css`), testes `node --test tests/*.test.ts`.

**Spec:** `docs/superpowers/specs/2026-12-09-cargas-visoes-design.md`

## Global Constraints

- Sem biblioteca nova: a grade do mês é feita à mão com `src/utils.ts` (`parseISO`, `shiftISO`, `localISO`).
- Nenhuma lógica nova em `src/screens/Dashboard.tsx` (1150 linhas). Só trocar duas definições locais por imports (Tasks 1 e 2).
- Visões somente leitura: sem arrastar, sem mudar status ou agendamento.
- Situação do carro, nesta ordem: `finalizado` (todas as entregas entregues/recusadas, pedido com ≥1 entrega), `no_cliente` (alguma `no_cliente`), `em_rota` (alguma `em_rota`, ou parte finalizada e o resto pendente), `a_sair` (todas pendentes ou pedido sem entregas).
- Colunas do quadro, em ordem: A sair, Em rota, No cliente, Finalizado.
- Filtro de tipo com **Caixaria** (`CXS`) como padrão, lembrado em `localStorage` na chave `cargas-visoes-tipo`. Período de Lista e Quadro: dia/semana/tudo, padrão **semana** (segunda a domingo). Calendário navega por mês.
- Faixa "Sem agendamento": só entregas de pedidos `CXS`, sem `scheduledAt`, agendáveis (`isSchedulable`, ou seja, não ESC) e não finalizadas.
- Progresso do carro (ex.: 3/7) conta as mesmas entregas que o `OrderCard` do `Dashboard` conta: as controláveis (`!isEscDelivery(order, nome)`); a situação usa todas as entregas, como o filtro "Finalizado" do `Dashboard`.
- Cores de status e do tipo: reusar as classes/variáveis que já existem em `src/styles.css` (`--blue*`, `type-pill`, `TYPE_CLASS`); sem paleta nova.
- Textos da interface em português. Commits em formato convencional. Esta pasta (Desktop) não é repositório git: o commit de cada task é feito no clone `C:\Users\Trabalho\HAJAN-git\Sistema-HAJAN` (branch própria a partir de `acompanhamento`) depois de copiar os arquivos da task.

## Review Focus

1. Pedido sem entregas: situação `a_sair`, não é `finalizado`, progresso 0/0 (Task 1).
2. Entrega recusada conta como finalizada: não entra na faixa "Sem agendamento" e fecha o carro (Tasks 1 e 3).
3. Pedido sem `deliveryDate`: some em dia/semana, aparece em "tudo", ordenado por último (Task 2).
4. Pesquisa com acento e várias palavras acha por cliente da entrega e por placa (Task 2).
5. Mês de 4 semanas exatas (fev/2027) e mês que ocupa 6 semanas (mai/2027) geram a grade certa; entrega agendada em dia de mês vizinho aparece na grade (Task 3).

---

### Task 1: Regras de situação do carro

**Files:**
- Create: `src/cargas/visoes.ts`, `tests/fixturasCargas.ts`
- Modify: `src/screens/Dashboard.tsx:46` (trocar a definição local de `isFinalizado` por import)
- Test: `tests/cargasVisoes.test.ts`

**Interfaces:**
- Produces (`src/cargas/visoes.ts`):
  - `type Situacao = 'a_sair' | 'em_rota' | 'no_cliente' | 'finalizado'`
  - `const SITUACOES: Situacao[]` (ordem das colunas) e `const SITUACAO_LABEL: Record<Situacao, string>` ("A sair", "Em rota", "No cliente", "Finalizado")
  - `isFinalizado(order: Pick<Order, 'deliveries'>): boolean`
  - `situacaoDoCarro(order: Pick<Order, 'deliveries'>): Situacao`
  - `progressoDoCarro(order: Pick<Order, 'type' | 'deliveries'>): { feitas: number; total: number }`
  - `proximaEntrega(order: Pick<Order, 'deliveries'>): Delivery | null` (primeira não finalizada por `seq`)
- Produces (`tests/fixturasCargas.ts`): `pedido(parcial?: Partial<Order>): Order` e `entrega(parcial?: Partial<Delivery>): Delivery`, com todos os campos obrigatórios preenchidos (`status: 'pendente'`, demais `null`) para os testes das Tasks 1 a 3.

- [ ] **Step 1: Escrever os testes que falham** em `tests/cargasVisoes.test.ts`, usando as fixtures:
  - `pedido sem entregas é "a_sair", não finalizado e progresso 0/0`
  - `todas pendentes é "a_sair"`
  - `alguma em_rota é "em_rota"`; `alguma no_cliente é "no_cliente"` (vale mesmo com outra em_rota)
  - `parte entregue e o resto pendente é "em_rota"`
  - `entregue e recusado juntos é "finalizado"` (recusado conta como finalizada)
  - `progresso ignora entregas ESC como o card` (pedido `CXS` com 3 entregas, uma `ESC LOJA 1` entregue e duas normais, uma entregue → `{ feitas: 1, total: 2 }`)
  - `proximaEntrega devolve a primeira não finalizada por seq` (entregas fora de ordem no array) e `null` quando tudo finalizado.
- [ ] **Step 2: Rodar e ver falhar:** `node --test tests/cargasVisoes.test.ts` → FAIL (módulo `src/cargas/visoes.ts` não existe).
- [ ] **Step 3: Implementar** as funções acima em `src/cargas/visoes.ts` usando `FINAL_STATUSES` e `isEscDelivery` de `src/types.ts`; `proximaEntrega` ordena uma cópia por `seq` (não muta o pedido).
- [ ] **Step 4: Trocar no `Dashboard.tsx`** a constante local `isFinalizado` (linha 46) por `import { isFinalizado } from '../cargas/visoes'`, sem mudar o comportamento.
- [ ] **Step 5: Verificar:** `node --test tests/cargasVisoes.test.ts` → PASS; `npm run typecheck` → sem erros.
- [ ] **Step 6: Commit** (`feat: regras de situação do carro para as visões de cargas`).

---

### Task 2: Filtros e período dos carros

**Files:**
- Create: `src/cargas/filtrarCarros.ts`
- Modify: `src/utils.ts` (exportar `mondayOf`), `src/screens/Dashboard.tsx:65` (importar `mondayOf` de `../utils` e apagar a constante local)
- Test: `tests/cargasFiltrar.test.ts`

**Interfaces:**
- Consumes: `isFinalizado`, `situacaoDoCarro`, `Situacao` (Task 1); `combina` de `src/filtros.ts`; `TYPE_ORDER`, `OrderType` de `src/types.ts`; fixtures da Task 1.
- Produces:
  - `utils.mondayOf(iso: string): string` (segunda-feira da semana de `iso`; mesma conta do `Dashboard`: `shiftISO(iso, -((parseISO(iso).getDay() + 6) % 7))`)
  - `type Periodo = 'dia' | 'semana' | 'tudo'`
  - `interface FiltroCarros { tipo: OrderType | 'todos'; situacao: Situacao | 'todas'; pesquisa: string; periodo: Periodo; data: string }`
  - `filtrarCarros(pedidos: Order[], filtro: FiltroCarros): Order[]` (devolve nova lista, ordenada por `deliveryDate` crescente com nulos por último, depois `TYPE_ORDER`, depois `number`)

- [ ] **Step 1: Escrever os testes que falham** em `tests/cargasFiltrar.test.ts` (pedidos `deliveryDate` e `type` conforme cada caso):
  - `mondayOf('2026-12-09') === '2026-12-07'` e `mondayOf('2026-12-13') === '2026-12-07'` (domingo)
  - `periodo "dia" só traz a data escolhida`
  - `periodo "semana" vai de segunda a domingo` (data `2026-12-09`: entra `2026-12-07` e `2026-12-13`; fica de fora `2026-12-06` e `2026-12-14`)
  - `pedido sem deliveryDate só aparece em "tudo", por último`
  - `tipo filtra por tipo de pedido; "todos" não filtra`
  - `situacao "finalizado" traz só carros finalizados`
  - `pesquisa ignora acento e acha por cliente da entrega` (entrega `name: 'AÇOUGUE SÃO JOSÉ'`, pesquisa `acougue jose`) e `acha por placa`
  - `não muda a lista recebida` (compara cópia antes/depois).
- [ ] **Step 2: Rodar e ver falhar:** `node --test tests/cargasFiltrar.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `mondayOf` em `src/utils.ts` e `filtrarCarros` em `src/cargas/filtrarCarros.ts`. O texto pesquisável de um pedido junta número, rota, cliente, placas e, de cada entrega, nome e cidade; usar `combina`.
- [ ] **Step 4: Trocar no `Dashboard.tsx`** a constante local `mondayOf` (linha 65) por import de `../utils`, sem mudar o comportamento.
- [ ] **Step 5: Verificar:** `node --test tests/cargasFiltrar.test.ts` e `node --test tests/*.test.ts` → PASS; `npm run typecheck` → sem erros.
- [ ] **Step 6: Commit** (`feat: filtros e período dos carros nas visões de cargas`).

---

### Task 3: Dados do calendário

**Files:**
- Create: `src/cargas/calendario.ts`
- Test: `tests/cargasCalendario.test.ts`

**Interfaces:**
- Consumes: `isSchedulable`, `FINAL_STATUSES`, `DeliveryStatus`, `Order` de `src/types.ts`; `shiftISO`, `parseISO` de `src/utils.ts`; fixtures da Task 1.
- Produces:
  - `interface ItemAgenda { orderId: string; orderNumber: number; seq: number; cliente: string; cidade: string; status: DeliveryStatus; dia: string | null }` (`dia` = `scheduledAt`, ou `deliveryDate` do pedido nos itens "sem agendamento")
  - `diasDoMes(mes: string): string[]` (`mes` = `AAAA-MM`; semanas completas segunda a domingo, tamanho múltiplo de 7)
  - `mesVizinho(mes: string, delta: number): string`
  - `entregasAgendadas(pedidos: Order[]): ItemAgenda[]` (toda entrega com `scheduledAt`)
  - `semAgendamento(pedidos: Order[]): ItemAgenda[]` (regra da faixa, ver Global Constraints)
  - `agruparPorDia(itens: ItemAgenda[]): Map<string, ItemAgenda[]>` (cada dia ordenado por `orderNumber`, depois `seq`)

- [ ] **Step 1: Escrever os testes que falham** em `tests/cargasCalendario.test.ts`:
  - `fevereiro de 2027 ocupa 28 dias, de 2027-02-01 a 2027-02-28`
  - `maio de 2027 ocupa 42 dias, de 2027-04-26 a 2027-06-06`
  - `mesVizinho('2026-12', 1) === '2027-01'` e `mesVizinho('2027-01', -1) === '2026-12'`
  - `entregasAgendadas lista só entregas com scheduledAt, com o dia agendado`
  - `entrega agendada em dia de mês vizinho entra na grade do mês` (agendada em `2027-06-02`, `diasDoMes('2027-05')` a contém e `agruparPorDia` a coloca nessa chave)
  - `semAgendamento só traz caixaria, não ESC e não finalizada` (casos: `PCS` fora; `ESC LOJA 2` fora; `recusado` fora; `entregue` fora; `pendente` sem data dentro, com `dia` igual ao `deliveryDate` do pedido; `scheduledAt` preenchido fora)
  - `agruparPorDia ordena por número do pedido e seq`.
- [ ] **Step 2: Rodar e ver falhar:** `node --test tests/cargasCalendario.test.ts` → FAIL.
- [ ] **Step 3: Implementar** as funções acima em `src/cargas/calendario.ts`. A grade começa na segunda-feira da semana do dia 1 e termina no domingo da semana do último dia do mês.
- [ ] **Step 4: Verificar:** `node --test tests/*.test.ts` → PASS; `npm run typecheck` → sem erros.
- [ ] **Step 5: Commit** (`feat: dados do calendário de cargas (grade do mês e agendamentos)`).

---

### Task 4: Contêiner, filtros, ligação no App e Lista

**Files:**
- Create: `src/cargas/useCarros.ts`, `src/screens/cargas/CargasVisoes.tsx`, `src/screens/cargas/FiltrosVisoes.tsx`, `src/screens/cargas/CarrosLista.tsx`, `src/cargas.css`
- Modify: `src/App.tsx` (linha 109: tipo de `visaoCargas`; linhas 328-338: botões e renderização)

**Interfaces:**
- Consumes: `filtrarCarros`, `FiltroCarros`, `Periodo` (Task 2); `situacaoDoCarro`, `progressoDoCarro`, `proximaEntrega`, `SITUACAO_LABEL`, `SITUACOES` (Task 1); `db` de `src/db.ts`.
- Produces:
  - `useCarros(): Order[] | undefined` (`useLiveQuery(() => db.orders.toArray(), [])`; `undefined` enquanto carrega)
  - `type VisaoCargas = 'lista' | 'quadro' | 'calendario'`
  - `CargasVisoes(props: { visao: VisaoCargas; date: string; onDateChange: (iso: string) => void; onOpenOrder: (id: string) => void })`: dono do estado dos filtros (tipo com padrão `CXS` lido/gravado em `cargas-visoes-tipo`, situação, pesquisa, período), renderiza `FiltrosVisoes` e a visão escolhida.
  - `FiltrosVisoes`: chips de tipo (Todos, Caixaria, Com osso, Charque, SPG com `TYPE_LABEL`), campo de pesquisa, seletor de situação e seletor de período com anterior/próximo/Hoje sobre `date`. Em `calendario` esconde situação e período.
  - `CarrosLista(props: { carros: Order[]; onOpenOrder: (id: string) => void })`: tabela com número, tipo, rota, placas, entrega (`fmtDate`), situação, progresso, próxima entrega (cliente e cidade) e kg (`fmtKg`); linha inteira clicável e acessível por teclado; estados de carregamento e "Nenhum carro nesse período."
- `App.tsx`: `visaoCargas` passa a ser `'dia' | 'lista' | 'quadro' | 'calendario' | 'historico'`; a barra ganha os botões Lista, Quadro e Calendário entre "Do dia" e "Histórico" (mesmas classes dos atuais); `CargasVisoes` renderiza quando a visão é uma das três novas. O `painel-shell` continua escondido fora de `'dia'`.

- [ ] **Step 1: Implementar** `useCarros`, `CargasVisoes`, `FiltrosVisoes` e `CarrosLista` com as interfaces acima; `CargasVisoes` chama `filtrarCarros` (com `periodo: 'tudo'` no calendário) e mostra um estado de carregamento enquanto `useCarros()` é `undefined`. Quadro e Calendário ainda mostram um parágrafo "Em construção" que a Task 5 e a Task 6 trocam.
- [ ] **Step 2: Estilizar** em `src/cargas.css` (importado por `CargasVisoes.tsx`), seguindo `anomalias.css`/`styles.css`: tabela rolável em telas estreitas (como `.tabela-rolagem`), chips com `aria-pressed`, foco visível.
- [ ] **Step 3: Ligar no `App.tsx`** como descrito acima.
- [ ] **Step 4: Verificar tipos e build:** `npm run typecheck` e `npm run build` → sem erros.
- [ ] **Step 5: Verificar no navegador:** `npm run dev` com o servidor local (`npm run server`) e abrir Cargas. Esperado: os cinco botões aparecem; "Lista" abre com Caixaria selecionado; trocar o tipo, recarregar a página e ver o tipo lembrado; trocar a semana com anterior/próximo; clicar numa linha abre o detalhe do pedido e o botão de voltar retorna à lista; "Do dia" e "Histórico" seguem iguais.
- [ ] **Step 6: Commit** (`feat: visão em lista das cargas e ligação das novas visões`).

---

### Task 5: Quadro

**Files:**
- Create: `src/screens/cargas/CarrosQuadro.tsx`
- Modify: `src/screens/cargas/CargasVisoes.tsx` (trocar o "Em construção" do quadro), `src/cargas.css`

**Interfaces:**
- Consumes: `SITUACOES`, `SITUACAO_LABEL`, `situacaoDoCarro`, `progressoDoCarro`, `proximaEntrega` (Task 1); estado e props de `CargasVisoes` (Task 4).
- Produces: `CarrosQuadro(props: { carros: Order[]; onOpenOrder: (id: string) => void })`

- [ ] **Step 1: Implementar** `CarrosQuadro`: quatro colunas na ordem de `SITUACOES`, cada uma com título, contagem e lista de cartões. Cada cartão (botão): número, tipo (`type-pill`), rota, placas, tira com uma bolinha por entrega colorida pelo status e com `title`/texto acessível "cliente: status", e a próxima entrega (cliente e cidade). Coluna vazia mostra "Nenhum carro".
- [ ] **Step 2: Estilizar** em `src/cargas.css`: colunas lado a lado em telas largas e empilhadas em telas estreitas, sem rolagem horizontal da página.
- [ ] **Step 3: Verificar:** `npm run typecheck` e `npm run build` → sem erros.
- [ ] **Step 4: Verificar no navegador:** abrir Cargas → Quadro. Esperado: a soma das contagens das quatro colunas é igual ao número de linhas da Lista com os mesmos filtros; a situação de cada carro bate com a da Lista; clicar num cartão abre o pedido; conferir nas larguras 375, 768 e 1280 px sem rolagem horizontal da página.
- [ ] **Step 5: Commit** (`feat: visão em quadro das cargas`).

---

### Task 6: Calendário

**Files:**
- Create: `src/screens/cargas/CarrosCalendario.tsx`
- Modify: `src/screens/cargas/CargasVisoes.tsx` (trocar o "Em construção" do calendário), `src/cargas.css`

**Interfaces:**
- Consumes: `diasDoMes`, `mesVizinho`, `entregasAgendadas`, `semAgendamento`, `agruparPorDia`, `ItemAgenda` (Task 3); `mesDe`, `rotuloMes` de `src/filtros.ts`; `STATUS_LABEL` de `src/types.ts`.
- Produces: `CarrosCalendario(props: { carros: Order[]; mesInicial: string; onOpenOrder: (id: string) => void })` (`carros` já filtrados por tipo e pesquisa, período `tudo`; `mesInicial` vem de `mesDe(date)`).

- [ ] **Step 1: Implementar** `CarrosCalendario`: estado local do mês; cabeçalho com mês (`rotuloMes`), anterior, próximo e "Hoje"; faixa "Sem agendamento (N)" acima da grade, com um botão por item (cliente, cidade, pedido, data prevista); grade de 7 colunas (seg a dom) via `diasDoMes`, dias do mês vizinho esmaecidos mas com seus itens; cada item mostra cliente, cidade, número do pedido e cor/rótulo do status; clicar em qualquer item chama `onOpenOrder(orderId)`. O dia de hoje fica destacado.
- [ ] **Step 2: Estilizar** em `src/cargas.css`: em telas estreitas a grade vira lista por dia (só dias com itens), para não ficar ilegível.
- [ ] **Step 3: Verificar:** `npm run typecheck` e `npm run build` → sem erros.
- [ ] **Step 4: Verificar no navegador:** abrir Cargas → Calendário. Esperado: entregas agendadas aparecem no dia certo; a quantidade da faixa "Sem agendamento" bate com as entregas de caixaria sem data, não ESC e não finalizadas vistas no detalhe de um pedido; mudar o tipo para "Com osso" esvazia a faixa; navegar entre meses mantém os dados; navegação por teclado alcança os itens; larguras 375, 768 e 1280 px sem rolagem horizontal da página.
- [ ] **Step 5: Commit** (`feat: visão em calendário das cargas`).

---

### Task 7: Fechamento

**Files:**
- Modify: `ATUALIZACOES.md` (uma entrada curta descrevendo as três visões, no formato das entradas existentes)

- [ ] **Step 1: Rodar tudo:** `npm test` → todos os testes passam; `npm run build` → sem erros.
- [ ] **Step 2: Conferir que nada mudou onde não devia:** abrir "Do dia" e "Histórico" e ver que se comportam como antes (filtro Finalizado e seletor de semana do "Do dia" funcionando, pois agora usam `isFinalizado` e `mondayOf` importados).
- [ ] **Step 3: Atualizar `ATUALIZACOES.md`** e rodar `graphify update .` para manter o grafo do projeto em dia.
- [ ] **Step 4: Commit** (`docs: registrar as visões de cargas em ATUALIZACOES`).
