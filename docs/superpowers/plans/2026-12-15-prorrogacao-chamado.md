# Prorrogação — 2º passo (chamado) e aviso de resposta: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Montar o e-mail do chamado de prorrogação (com tabela de parcelas e formulário .xlsx preenchido) para a pessoa conferir e enviar, registrar cada prorrogação e avisar no sino quando chegar resposta na caixa do Gmail.

**Architecture:** Tabela `prorrogacoes` + rotas `/api/prorrogacoes` no servidor; texto do chamado e cálculo de datas puros em `src/cargas/`; preenchimento do modelo .xlsx editando o XML com `fflate`; leitor IMAP somente leitura (`imapflow`) com a caixa injetável, que casa respostas pelo número da nota e cria notificações com `criarNotificacaoUmaVez`. Front: janela "Abrir chamado" e lista de prorrogações na tela do pedido.

**Tech Stack:** Node (express 5, `node:sqlite`, `fflate`), `imapflow` (única dependência nova), React/TS, testes `node --test tests/*.test.ts`.

**Spec:** `docs/superpowers/specs/2026-12-15-prorrogacao-chamado-design.md`

## Global Constraints

- O sistema **não envia e-mail**: a pessoa confere, anexa e envia. Leitura da caixa **somente leitura** (`readOnly`), sem alterar marcações; só remetente, assunto e data da resposta são guardados — nunca o corpo nem anexos.
- Senha de app **só** em variável de ambiente (`FRIBOI_GMAIL_USUARIO`, `FRIBOI_GMAIL_SENHA_APP`): nunca em código, banco, log, resposta da API ou teste. Sem as variáveis o leitor fica desligado e tudo funciona no modo manual.
- Falha do Gmail nunca derruba nem trava o servidor; erro registrado sem segredo, nova tentativa na rodada seguinte.
- **Repositório público:** nenhum cliente, nota, valor, CNPJ ou nome de pessoa reais em código, testes, commits ou PR. O modelo real da planilha fica só no servidor (`DATA_DIR`), nunca no repositório; testes usam um modelo falso com o mesmo layout.
- Pedidos **CHQ e SPG** apenas. Parcelas por nota: no máximo **3** (linhas 16 a 18 do modelo). Motivo fixo: "Atraso na entrega do cliente" (o "X" é uma forma desenhada no modelo: não tocar no desenho nem na imagem).
- Resposta casa quando: remetente diferente da própria conta, recebida **depois** do registro, e o assunto traz o número de uma das notas registradas (número inteiro, não pedaço de outro número). Fora disso, nenhum aviso. Lembrete único após **2 dias corridos** sem resposta.
- Rotas novas: `/prorrogacoes` abertas a logística e vendas (`server/equipes.js`, `AREAS_COMUNS`); enviar/trocar o modelo da planilha só administração/TI (checado na rota).
- Datas em ISO (`AAAA-MM-DD`) nas APIs; na tela e nos textos, `dd/mm/aaaa`; valores `1.234,56`.
- Português nos nomes e mensagens; funções < 50 linhas; sem `any`; sem `console.log` de depuração; sem IDs de sessão ou segredos em log.

## Review Focus

- Nota `1234` não pode casar com o assunto "NF 123456": teste de limites do número (Task 4).
- Mensagem enviada pela própria conta, ou anterior ao registro, não gera aviso (Task 4).
- A mesma mensagem lida em duas rodadas gera **um** aviso só (Task 4).
- Gmail fora do ar / senha errada: servidor segue, estado mostra erro sem a senha (Task 4).
- Modelo de planilha com layout diferente é recusado; mais de 3 parcelas é recusado; `&` e `<` no nome do cliente não quebram o XML (Task 3).
- Vencimento em dezembro + dias cruzando o ano dá o ano seguinte (Task 2).
- Equipe sem permissão não envia o modelo (Task 3); vendas/logística acessam as rotas comuns (Task 1).

---

### Task 1: Registro das prorrogações e rotas

**Files:**
- Create: `server/prorrogacoes.js`, `server/prorrogacoesRoutes.js`, `tests/prorrogacoes.test.ts`, `tests/prorrogacoesRoutes.test.ts`
- Modify: `server/index.js` (montar `app.use('/api/prorrogacoes', prorrogacoesRouter)` junto de `/api/notificacoes`), `server/equipes.js` (`AREAS_COMUNS` ganha `'/prorrogacoes'`), `tests/equipes.test.ts`

**Interfaces:**
- Produces (`server/prorrogacoes.js`):
  - `prepararProrrogacoes(db): db` — `CREATE TABLE IF NOT EXISTS prorrogacoes (id INTEGER PRIMARY KEY AUTOINCREMENT, tipo TEXT NOT NULL, numero TEXT NOT NULL, rota TEXT NOT NULL DEFAULT '', cliente TEXT NOT NULL DEFAULT '', etapa TEXT NOT NULL, notas TEXT NOT NULL, assunto TEXT NOT NULL DEFAULT '', situacao TEXT NOT NULL DEFAULT 'aguardando', criada_em TEXT NOT NULL, respondida_em TEXT, origem_resposta TEXT, remetente TEXT, assunto_resposta TEXT, aviso_atraso_em TEXT)`.
  - `registrarProrrogacao(db, { tipo, numero, rota, cliente, etapa, notas, assunto }, agora = new Date()): Prorrogacao` — `tipo` ∈ `CHQ|SPG`, `etapa` ∈ `pedido|chamado`, `notas` array de strings não vazio (cada uma só dígitos e `-`/`.` removidos, trim), textos cortados em 200 caracteres; entrada inválida lança `Error` com `status = 400`.
  - `listarDoPedido(db, { tipo, numero, rota }): Prorrogacao[]` (mais nova primeiro); `abertas(db): Prorrogacao[]` (situação `aguardando`, mais antiga primeiro); `marcarRespondida(db, id, { origem: 'manual' | 'email', remetente?, assuntoResposta?, em? }): Prorrogacao` (só se `aguardando`; já respondida/cancelada devolve o registro como está; id inexistente → `status = 404`); `cancelarProrrogacao(db, id): Prorrogacao` (idem); `devendoLembrete(db, agora, dias = 2): Prorrogacao[]`; `anotarLembrete(db, id, agora): void`.
  - `Prorrogacao` (camelCase): `{ id, tipo, numero, rota, cliente, etapa, notas: string[], assunto, situacao: 'aguardando'|'respondida'|'cancelada', criadaEm, respondidaEm, origemResposta, remetente, assuntoResposta, avisoAtrasoEm }`.
- Produces (`server/prorrogacoesRoutes.js`): `router` (express) e `bancoProrrogacoes()` (singleton `prepararProrrogacoes(gravar())`). `GET /` (`?tipo&numero&rota`) → `{ itens }`; `POST /` (corpo do `registrarProrrogacao`) → 201 com o registro; `POST /:id/respondida` → registro (`origem: 'manual'`); `POST /:id/cancelar` → registro. `:id` inteiro positivo, senão 400.
- Consumes: `gravar` de `server/emissorBanco.js`; `Object.assign(new Error(msg), { status })` como em `usuariosRoutes.js`.

- [ ] **Step 1: Testes do registro** em `tests/prorrogacoes.test.ts` (banco em memória `new DatabaseSync(':memory:')`): `registra e lista pelo pedido, mais nova primeiro`; `só CHQ e SPG, etapa e notas válidas` (CXS → `status` 400; `notas: []` → 400; nota com letras → 400); `marcar como respondida muda a situação uma vez e guarda origem e remetente`; `cancelar não reabre nem altera uma respondida`; `id inexistente dá 404`; `devendoLembrete só traz aguardando com 2 dias ou mais e sem aviso anotado`; `abertas não traz respondidas nem canceladas`.
- [ ] **Step 2: Rodar** `node --test tests/prorrogacoes.test.ts` → falha (módulo não existe).
- [ ] **Step 3: Implementar** `server/prorrogacoes.js` conforme Interfaces (`notas` guardada como JSON).
- [ ] **Step 4: Rodar** → passa.
- [ ] **Step 5: Testes das rotas** em `tests/prorrogacoesRoutes.test.ts` (express + `router` direto, banco temporário por `FRIBOI_DB`, como `tests/chatRoutes.test.ts`): `POST cria e GET lista pelo pedido`; `POST /:id/respondida e /:id/cancelar`; `id não numérico dá 400`; `corpo inválido dá 400`. Em `tests/equipes.test.ts`: logística e vendas passam em `GET /prorrogacoes` e `POST /prorrogacoes/1/respondida`.
- [ ] **Step 6: Implementar** `server/prorrogacoesRoutes.js`, montar em `server/index.js`, incluir `/prorrogacoes` em `AREAS_COMUNS`.
- [ ] **Step 7: Rodar** `node --test tests/prorrogacoes.test.ts tests/prorrogacoesRoutes.test.ts tests/equipes.test.ts` → passa.
- [ ] **Step 8: Commit** `feat: registro das prorrogações e rotas`.

---

### Task 2: Datas e texto do e-mail do chamado

**Files:**
- Create: `src/cargas/chamadoProrrogacao.ts`, `tests/chamadoProrrogacao.test.ts`

**Interfaces:**
- Produces (`src/cargas/chamadoProrrogacao.ts`):
  - `export const MAX_PARCELAS = 3`
  - `export function somarDias(iso: string, dias: number): string` — ISO → ISO, em UTC (sem fuso).
  - `export const dataBr = (iso: string): string` — `2026-12-04` → `04/12/2026`; `export const valorBr = (valor: number): string` — `1234.56` → `1.234,56`.
  - `export interface Parcela { valor: number; vencimento: string }`; `export interface NotaChamado { nota: string; parcelas: Parcela[] }`
  - `export interface DadosChamado { apelido: string; cliente: string; codigo: string; notas: NotaChamado[]; dias: number; tipo: string; numero: number | string; unidade: string; assinatura: string; hora?: number }`
  - `export function montarChamado(dados: DadosChamado): { assunto: string; corpo: string }`
- Consumes: nada de outras tasks.

- [ ] **Step 1: Testes** (valores inventados): `somarDias cruza mês e ano` (`somarDias('2026-12-18', 17) === '2027-01-04'`); `datas e valores em formato brasileiro`; `montarChamado` com duas notas (`100001` com 3 parcelas, `100002` com 1):
  - `assunto === 'Chamado Prorrogação NF JBS 100001 / 100002 (LOJA EXEMPLO – 999111)'`
  - `corpo` linha a linha: `Prezados,` · vazio · `Boa tarde! Favor abrir Chamado p/ solicitar Prorrogação por Atraso na Entrega conforme autorizado vide e-mail anexo:` · vazio · `LOJA EXEMPLO LTDA (999111)` · vazio · `NF JBS 100001 (Pedido CHQ nº 42 AAA/BBB)` · `Valor | Data Vencimento | dias a prorrogar | Nova Data Vencimento` · uma linha por parcela `1.234,56 | 04/12/2026 | 17 | 21/12/2026` · vazio · `NF JBS 100002 (Pedido CHQ nº 42 AAA/BBB)` … · vazio · `Segue anexo:` · `01 arquivo c/ NF JBS 100001` · `01 arquivo c/ NF JBS 100002` · `02 arquivos c/ Formulário Prorrogação` · `Favor verificar, aguardamos retorno.` · vazio · `Atenciosamente,` · assinatura.
  - saudação pela hora (`Bom dia`/`Boa tarde`/`Boa noite` como em `emailProrrogacao.ts`); sem `codigo`, o código e os parênteses somem; `dias` ≤ 0 ou parcela sem vencimento deixa `__`.
  - mais de `MAX_PARCELAS` parcelas numa nota: `montarChamado` lança `Error`.
- [ ] **Step 2: Rodar** `node --test tests/chamadoProrrogacao.test.ts` → falha.
- [ ] **Step 3: Implementar** o módulo (puro, sem DOM); reaproveitar a saudação da mesma forma que `src/cargas/emailProrrogacao.ts` (extrair para exportar só se simples; senão repetir 3 linhas).
- [ ] **Step 4: Rodar** → passa. **Step 5: Commit** `feat: texto e datas do e-mail do chamado de prorrogação`.

---

### Task 3: Formulário preenchido (planilha)

**Files:**
- Create: `server/formularioProrrogacao.js`, `tests/fixturaFormulario.ts` (monta um modelo falso), `tests/formularioProrrogacao.test.ts`
- Modify: `server/prorrogacoesRoutes.js` (rotas do formulário e do modelo), `server/config.js` (`MODELO_PRORROGACAO` = `process.env.FRIBOI_MODELO_PRORROGACAO ?? path.join(DATA_DIR, 'modelo-formulario-prorrogacao.xlsx')`)

**Interfaces:**
- Produces (`server/formularioProrrogacao.js`):
  - `validarModelo(bytes: Uint8Array): void` — lança `Error` com `status = 400` se não for .xlsx válido ou se faltar o layout: planilha 1 deve ter as células `C6`, `G6`, `C8`, `G8`, `C16:G18` e os textos "Cliente:", "NF", "Valor", "Data Vencimento" (como string compartilhada **ou** inline).
  - `modeloExiste(caminho = MODELO_PRORROGACAO): boolean`; `guardarModelo(bytes, caminho = MODELO_PRORROGACAO): void` (valida, grava em arquivo temporário e renomeia); `lerModelo(caminho = MODELO_PRORROGACAO): Buffer` (sem modelo → `status = 409`, "o modelo do formulário ainda não foi enviado").
  - `preencherFormulario(modelo: Uint8Array, dados: DadosFormulario): Uint8Array` com `DadosFormulario = { data: string; unidade: string; cliente: string; divisao: number; parcelas: Array<{ nota: string; valor: number; vencimento: string; dias: number; novaData: string }> }` (ISO nas datas, 1 a 3 parcelas; fora disso `status = 400`). Edita **só** o XML da planilha 1 com `fflate`: `C6` data, `G6` unidade, `C8` cliente, `G8` divisão, linhas 16–18 colunas `C..G` (NF, valor, vencimento, dias, nova data); linhas sem parcela ficam vazias; textos como string inline com `&`, `<`, `>` escapados; datas como número serial do Excel (dias desde 1899‑12‑30); o estilo (`s=`) de cada célula é mantido; todos os demais arquivos do pacote (desenho, imagem, estilos, textos) saem **byte a byte iguais**.
  - `nomeDoArquivo({ nota, tipo, numero, unidade, cliente }): string` — `FORMULARIO PRORROGACAO NF JBS <nota> Pedido Hajan <tipo> <numero> <unidade> - <cliente>.XLSX`, sem caracteres proibidos em nome de arquivo (`\/:*?"<>|`).
- Produces (rotas): `GET /api/prorrogacoes/formulario/modelo` → `{ existe: boolean, podeEnviar: boolean }`; `PUT /api/prorrogacoes/formulario/modelo` (corpo binário `express.raw({ type: '*/*', limit: '5mb' })`, só `administracao`/`ti` — outros 403) → `{ existe: true }`; `POST /api/prorrogacoes/formulario` (JSON: `DadosFormulario` + `tipo`, `numero`, `nota`) → o .xlsx (`Content-Type` das planilhas, `Content-Disposition` com nome ASCII e `filename*` UTF‑8); sem modelo → 409.
- Consumes: `DATA_DIR` de `server/config.js`; `gereSistema`, `papel` de `server/equipes.js`/`server/acesso.js`; `fflate` (`unzipSync`, `zipSync`).

- [ ] **Step 1: Fixture** `tests/fixturaFormulario.ts`: `export function modeloFalso(): Uint8Array` monta com `fflate` um .xlsx mínimo com o mesmo layout: `sheet1.xml` com as células citadas (estilos `s="1"` etc.), rótulos como strings compartilhadas ("Cliente:", "NF", "Valor", "Data Vencimento"), `xl/drawings/drawing1.xml` contendo `<a:t>  X</a:t>` e um `xl/media/imagem.png` de bytes fixos. Nomes e valores inventados.
- [ ] **Step 2: Testes** (`tests/formularioProrrogacao.test.ts`): `preenche as células e mantém o resto byte a byte` (desenho, imagem e estilos idênticos; `C6` recebe o número serial do Excel da data (dias desde 1899‑12‑30; o teste confere `1899-12-30 → 0` e `1900-01-01 → 2`, e depois calcula a data de teste pela mesma regra)); `escapa & e < no cliente`; `limpa as linhas sem parcela`; `recusa 0 e 4 parcelas`; `validarModelo recusa arquivo que não é xlsx e planilha sem o layout`; `nomeDoArquivo troca caracteres proibidos`; `sem modelo gravado dá 409`. Rotas (express + router, banco/DATA_DIR temporários): `PUT do modelo por administração grava; por vendas dá 403`; `POST devolve xlsx que o próprio validarModelo aceita`; `GET modelo informa existe e podeEnviar`.
- [ ] **Step 3: Rodar** → falha. **Step 4: Implementar** `server/formularioProrrogacao.js` + rotas + `MODELO_PRORROGACAO`.
- [ ] **Step 5: Rodar** `node --test tests/formularioProrrogacao.test.ts` → passa.
- [ ] **Step 6: Conferência manual com o modelo real** (fora do repositório): abrir o modelo em `o modelo real (fora do repositório)` com `guardarModelo` em um `DATA_DIR` temporário, gerar o formulário e abrir o resultado no Excel/LibreOffice para ver que logo e o "X" continuam no lugar. Registrar no relatório; **nada disso entra no commit**.
- [ ] **Step 7: Commit** `feat: formulário de prorrogação preenchido a partir do modelo`.

---

### Task 4: Leitor da caixa do Gmail e avisos

**Files:**
- Create: `server/leitorGmail.js`, `server/gmailImap.js`, `tests/leitorGmail.test.ts`
- Modify: `package.json` (+ lockfile; `imapflow`), `server/config.js` (`GMAIL_USUARIO`, `GMAIL_SENHA_APP`, `GMAIL_INTERVALO_MS = 300000`), `server/prorrogacoesRoutes.js` (`GET /leitor`), `server/index.js` (iniciar o leitor depois do `listen`, dentro de `try/catch`), `src/notificacoes/resumo.ts` + `tests/resumoNotificacao.test.ts`

**Interfaces:**
- Produces (`server/leitorGmail.js`):
  - `casarResposta(mensagem: Mensagem, abertas: Prorrogacao[], propriaConta: string): Prorrogacao[]` — `Mensagem = { chave: string; de: string; assunto: string; recebidaEm: Date }`. Casa uma prorrogação quando `de` (minúsculas) ≠ `propriaConta`, `recebidaEm > criadaEm` e o assunto contém uma de suas notas **como número inteiro** (`(?<!\d)NOTA(?!\d)`).
  - `criarLeitorGmail({ db, usuario, abrirCaixa, notificar, agora = () => new Date(), intervaloMs }): { rodarUmaVez(): Promise<void>; iniciar(): void; parar(): void; estado(): { ligado: boolean; ultimaVerificacao: string | null; ultimoErro: string | null } }`. `abrirCaixa(): Promise<{ buscarDesde(data: Date): Promise<Mensagem[]>; fechar(): Promise<void> }>` é injetado (nos testes, uma caixa falsa). `rodarUmaVez`: (1) sempre cuida dos **lembretes** (`devendoLembrete` → notificação única `prorrogacao-atraso-<id>` e `anotarLembrete`); (2) se `usuario` e `abrirCaixa` existem e há `abertas`, busca desde a `criadaEm` mais antiga, e para cada mensagem que casa: `marcarRespondida(..., { origem: 'email', remetente, assuntoResposta })` em cada prorrogação casada e **uma** notificação `prorrogacao-resposta-<chave da mensagem>`; (3) erros: guarda `ultimoErro` (sem a senha: trocar qualquer ocorrência da senha por `***`), nunca relança, sempre `fechar()`.
  - `notificar({ titulo, mensagem, chave })` é ligado ao `criarNotificacaoUmaVez` com `equipes: ['logistica', 'vendas']`, `rota: 'cargas'`. Títulos: `Pedido <numero> (<charque|SPG>): prorrogação respondida` (mensagem: remetente e assunto, 2 linhas) e `Pedido <numero> (<charque|SPG>): prorrogação sem resposta` (mensagem: cliente e dias desde o envio).
- Produces (`server/gmailImap.js`): `abrirCaixaImap({ usuario, senha }): Promise<Caixa>` com `imapflow` (`imap.gmail.com:993`, `secure: true`, `logger: false`, caixa `INBOX` aberta com `readOnly: true`, busca por `since` e `envelope`/`internalDate` só — **nada que marque como lida**; timeout de conexão e de operação de 30 s). Sem teste automático contra o Gmail real.
- Produces (`GET /api/prorrogacoes/leitor`): `{ ligado, ultimaVerificacao, ultimoErro }` do leitor atual (leitor desligado → `ligado: false`).
- Produces (`src/notificacoes/resumo.ts`): o regex `DE_PEDIDO` e o mapa `ACAO` reconhecem `prorrogação respondida` → "Prorrogação respondida" e `prorrogação sem resposta` → "Prorrogação sem resposta", mantendo `pedido` (tipo e número) para o clique abrir o pedido.
- Consumes: Task 1 (`abertas`, `marcarRespondida`, `devendoLembrete`, `anotarLembrete`), `criarNotificacaoUmaVez`/`bancoNotificacoes` de `server/notificacoes*.js`.

- [ ] **Step 1: Testes de `casarResposta`** (dados inventados): `casa pelo número da nota no assunto, com Re: e outros textos`; `1234 não casa com NF 123456`; `mensagem da própria conta não casa`; `mensagem anterior ao registro não casa`; `uma mensagem com duas notas casa as duas prorrogações`; `remetente em maiúsculas é igualado`.
- [ ] **Step 2: Testes do leitor com caixa falsa**: `resposta casada marca respondida e cria um aviso`; `a mesma mensagem em duas rodadas gera um aviso só`; `sem usuário configurado só roda os lembretes e estado().ligado é false`; `falha de conexão guarda ultimoErro sem a senha e não relança` (a falha traz a senha no texto: o estado mostra `***`); `a caixa é fechada mesmo com erro`; `lembrete após 2 dias sai uma vez só`; `prorrogação respondida à mão ou cancelada não é buscada`; `primeira rodada só olha mensagens depois do registro mais antigo` (`buscarDesde` recebe essa data).
- [ ] **Step 3: Teste do resumo** em `tests/resumoNotificacao.test.ts`: título `Pedido 42 (charque): prorrogação respondida` → `{ titulo: 'Prorrogação respondida', pedido: { tipo: 'CHQ', numero: 42 } }`; idem `sem resposta` e SPG.
- [ ] **Step 4: Rodar** → falha. **Step 5: Implementar** `leitorGmail.js`, `gmailImap.js`, config, rota `/leitor`, ligação no `index.js` (variáveis ausentes → leitor criado sem caixa, só lembretes; log de uma linha "aviso de resposta por Gmail desligado") e o ajuste de `resumo.ts`. `npm install imapflow`.
- [ ] **Step 6: Rodar** os testes novos + `npx tsc --noEmit -p .` → passa. **Step 7: Commit** `feat: leitor da caixa do Gmail avisa quando respondem a prorrogação`.

---

### Task 5: Janela "Abrir chamado"

**Files:**
- Create: `src/screens/ChamadoProrrogacao.tsx`
- Modify: `src/api.ts` (métodos novos), `src/screens/OrderDetail.tsx` (botão ao lado de `BotaoEmailProrrogacao`, só CHQ e SPG), `src/moderno.css` só se faltar classe (reaproveitar `email-atraso`, `botao-prorrogacao`)

**Interfaces:**
- Produces (`src/api.ts`): `prorrogacoesDoPedido(tipo, numero, rota): Promise<{ itens: Prorrogacao[] }>`; `registrarProrrogacao(dados): Promise<Prorrogacao>`; `marcarProrrogacaoRespondida(id)`; `cancelarProrrogacao(id)`; `estadoModeloFormulario(): Promise<{ existe: boolean; podeEnviar: boolean }>`; `enviarModeloFormulario(arquivo: File): Promise<{ existe: boolean }>`; `baixarFormulario(dados): Promise<{ blob: Blob; nome: string }>`; `estadoLeitorGmail(): Promise<{ ligado: boolean; ultimaVerificacao: string | null; ultimoErro: string | null }>`. O tipo `Prorrogacao` (campos da Task 1) é exportado de `src/types.ts`.
- Produces (`ChamadoProrrogacao.tsx`): `export function BotaoChamadoProrrogacao({ order }: { order: Order })` — botão "Abrir chamado" e `<dialog>` modal (mesmo padrão e foco de `EmailProrrogacao.tsx`).
- Consumes: Task 2 (`montarChamado`, `somarDias`, `dataBr`, `MAX_PARCELAS`), Task 3 e 4 (rotas), `clientesDoPedido`/`notasDoPedido` e `escolherLoja` como no 1º e-mail, `linkGmail` de `src/emissor/emailCarro.ts`.

Comportamento da janela:
- Escolher o cliente (como no 1º e-mail); código do cliente pelo cadastro (mesma busca de loja) e editável; notas sugeridas pelo pedido, editáveis.
- Para cada nota, uma grade de até 3 linhas "Valor" e "Vencimento" digitadas (campos numérico e de data); um campo "Dias a prorrogar" para todas; a "Nova data" aparece calculada ao lado de cada linha (`somarDias`).
- Campos "Para" e "Assinatura" lembrados no navegador (`hajan-chamado-para`, `hajan-chamado-assinatura`); "Unidade do pedido" reaproveita a chave `hajan-prorrogacao-unidade` do 1º e-mail; "Divisão comercial" começa em 1 (lembrada).
- Assunto e corpo vêm de `montarChamado`, editáveis; editar à mão não é sobrescrito até algum campo mudar (como no 1º e-mail). Aviso fixo sob o assunto: "Mantenha o número da nota no assunto: é por ele que o sistema acha a resposta."
- Botões: "Baixar formulário" (um arquivo por nota, só habilitado com a nota completa; se o modelo não existe mostra "o modelo do formulário ainda não foi enviado" e, quando `podeEnviar`, o botão "Enviar modelo (.xlsx)"), "Abrir no Gmail" (abre `linkGmail(para, assunto, corpo)` e registra a prorrogação com etapa `chamado`; falha ao registrar mostra aviso mas o Gmail abre mesmo assim), "Copiar".
- Texto de ajuda: "Anexe no Gmail: a nota, o e-mail de autorização e o(s) formulário(s) baixados."

- [ ] **Step 1: Métodos de `src/api.ts`** (seguindo `request`/`requestPlanilha`); `tsc` limpo.
- [ ] **Step 2: Componente** e botão no `OrderDetail.tsx`.
- [ ] **Step 3: Verificar** `npx tsc --noEmit -p .` e `npx vite build` sem erro; `node --test tests/chamadoProrrogacao.test.ts` ainda passa. (Sem framework de teste de componente no repositório: a verificação visual é a Task 6.)
- [ ] **Step 4: Commit** `feat: janela para abrir o chamado de prorrogação`.

---

### Task 6: Lista no pedido, registro do 1º e-mail, atualizações e verificação ponta a ponta

**Files:**
- Create: `src/screens/ProrrogacoesDoPedido.tsx`
- Modify: `src/screens/EmailProrrogacao.tsx` (registrar ao abrir no Gmail), `src/screens/OrderDetail.tsx` (montar a lista), `ATUALIZACOES.md`

**Interfaces:**
- Produces: `export function ProrrogacoesDoPedido({ order, aoMudar }: { order: Order; aoMudar?: () => void })` — lista as prorrogações do pedido (`prorrogacoesDoPedido`), cada uma com etapa ("1º e-mail" / "Chamado"), notas, situação e data; em `aguardando`: botões "Marcar como respondida" e "Cancelar"; quando existe 1º e-mail `respondida` e ainda não há chamado: destaque "Respondido — abrir chamado". Mostra também o estado do leitor ("Aviso automático: desligado | ligado, última verificação …" e o erro, se houver). Sem prorrogações → não ocupa espaço.
- Consumes: Tasks 1, 4 e 5.

- [ ] **Step 1:** em `EmailProrrogacao.tsx`, ao clicar "Abrir no Gmail", registrar com `api.registrarProrrogacao({ tipo: order.type, numero: String(order.number), rota: order.route, cliente: apelido, etapa: 'pedido', notas: listaNotas, assunto })`; falha de registro não impede abrir o Gmail (mostra o aviso da janela).
- [ ] **Step 2:** criar `ProrrogacoesDoPedido.tsx` e montar no `OrderDetail.tsx` (CHQ e SPG) abaixo dos botões; atualizar a lista a cada abertura do pedido e depois de qualquer ação.
- [ ] **Step 3:** entrada no `ATUALIZACOES.md` (mesmo tom das anteriores): chamado com tabela e formulário, registro das prorrogações, aviso no sino quando respondem, lembrete de 2 dias, marcação manual; como ligar o aviso automático (`FRIBOI_GMAIL_USUARIO`, `FRIBOI_GMAIL_SENHA_APP` com senha de app; verificação em duas etapas); enviar o modelo da planilha uma vez (administração/TI); o sistema só lê a caixa e não envia nada.
- [ ] **Step 4: Suíte** com `data/hajan.db` copiado de `C:/Users/Trabalho/HAJAN-teste-online/hajan-escritorio-2026-12-03.db`: `node --test tests/*.test.ts` (só falha `tests/instrucaoDoPdf.test.ts`, que nunca se commita), `npx tsc --noEmit -p .`, `npx vite build`; apagar `data/hajan.db*`.
- [ ] **Step 5: Fumaça local** (porta 8790, cópia do banco em pasta temporária, senha mestre descartável, **nunca a porta 8787 nem o banco real**; Gmail **desligado**): registrar um 1º e-mail, ver a lista, marcar respondida, subir o modelo falso (ou o real só na máquina), gerar formulário, conferir o .xlsx abrindo; testar o leitor com uma caixa falsa nos testes (não conectar ao Gmail real nesta etapa). No navegador: abrir o chamado de um pedido CHQ/SPG, preencher parcelas de 17 dias em dezembro e ver a nova data no ano seguinte, baixar o formulário, "Abrir no Gmail" registra, lista mostra a situação. Registrar evidências.
- [ ] **Step 6: Commit** `feat: lista de prorrogações no pedido e atualizações`; depois da revisão final, `git push -u origin feat/prorrogacao-chamado` e PR com base `acompanhamento` descrevendo: o que muda, variáveis novas, como gerar a senha de app, modelo da planilha enviado só pelo painel, dependência nova `imapflow`, e que o aviso automático só liga com as variáveis (checklist pós-deploy: configurar variáveis no Railway, enviar o modelo, registrar uma prorrogação de teste e conferir o estado do leitor).
