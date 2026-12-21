# Anexos do e-mail entram sozinhos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O servidor busca no Gmail (só leitura) os anexos de preços, AP´s, posição de títulos, RA e faturamento, entrega ao código que já os guarda, registra cada tentativa e avisa falha/atraso numa tela e no sino.

**Architecture:** Rodada própria (10 min), separada do leitor de prorrogações. `abrirCaixaImap` ganha listar/baixar anexos (PEEK). Regras puras escolhem o anexo mais recente por tipo; `remetenteAutenticado` (já existe em `server/emailsAnomalia.js`) barra remetente falso. Cada anexo vira uma linha em `entradas_email` (memória de tentativas). A entrega chama direto as funções que as rotas do script já usam.

**Tech Stack:** Node (`node:sqlite`, `node:test`), Express, `imapflow`, React + TypeScript (Vite).

**Spec:** `docs/superpowers/specs/2026-12-21-anexos-do-email-design.md`

## Global Constraints

- Caixa só leitura: nunca apagar, mover, marcar ou responder e-mail; download com `maxBytes`.
- Anexo só `.xlsx`, até 20 MB; o nome do anexo nunca vira caminho de arquivo.
- Senha de app e conteúdo de e-mail não entram em log nem em erro (reusar `textoDoErro` de `leitorGmail.js`: exportá-lo).
- Não alterar `leitorGmail.js` (além de exportar `textoDoErro`), os scripts `.gs`, nem as rotas existentes (só extrair funções).
- Estoque, PDFs de instrução e "PEDIDOS HAJAN" ficam fora.
- Janela de busca 7 dias (preços 10). Prazo de atraso: preços 8 dias, `ap`/`titulos`/`ra`/`faturamento` 3 dias.
- Testes: rodar cada arquivo separado (`node --test tests/<arquivo>.test.ts`); 41 falhas da suíte completa dependem de `data/hajan.db` e existem na base (comparar por nome).
- Textos para o usuário em português; um commit por tarefa, mensagens em formato `tipo: descrição`.

## Review Focus

- E-mail com anexo igual reaparecendo a cada rodada (não pode reenviar nem renotificar).
- Dois e-mails do mesmo tipo na janela: vale só o mais recente; um mais antigo nunca sobrescreve o novo.
- Remetente forjado com o nome certo do arquivo (Authentication-Results ausente ou falho): não importa e registra `ignorado`.
- Arquivo `.xlsx` corrompido ou de outro formato: `erro` com motivo, no máximo 3 tentativas, um aviso só.
- Gmail fora do ar/credencial recusada: rodada falha sem derrubar o servidor; erro registrado uma vez por mudança.
- Nome com acento/apóstrofo ("POSIÇÃO DE TÍTULO", "AP´S") e caixa diferente casam como no script.

---

### Task 1: Regras e escolha dos anexos (puro)

**Files:**
- Create: `server/anexosRegras.js`
- Test: `tests/anexosRegras.test.ts`

**Interfaces:**
- Produces:
  - `REGRAS: Array<{ tipo: 'precos'|'ap'|'titulos'|'ra'|'faturamento', assunto: string, nome: RegExp, dominio: string, remetente?: string, dias: number, prazoDias: number }>`
  - `normalizarNome(nome: string): string` (NFD sem marcas, sem `´’'\``, maiúsculas, trim)
  - `escolherAnexos(mensagens: Mensagem[], regras = REGRAS, { precosRemetente = '' } = {}): Candidato[]`
    - `Mensagem = { chave: string, uid: number, de: string, assunto: string, recebidaEm: Date, autenticacao: string, anexos: Array<{ parte: string, nome: string, tamanho: number }> }`
    - `Candidato = { tipo, uid, parte, nome, tamanho, chave: string /* messageId|nome|tamanho */, dataEmail: Date }`

- [ ] **Step 1: testes** (um `test` por linha): casa `TABELA 14 a 18.12.xlsx` de `x@friboi.com.br` como `precos`; `POSIÇÃO DE TÍTULO - HAJAN.xlsx` com assunto contendo "POSIÇÃO TÍTULO" casa `titulos` e `APS DISPONÍVEIS 18.12.xlsx` casa `ap`; `RA AGUARDANDO ASSINATURA.xlsx` com assunto "RAs Assinatura" casa `ra`; `FATURAMENTO HAJAN 21.12.xlsx` casa `faturamento` sem assunto; assunto errado não casa; remetente de outro domínio não casa; `precosRemetente` definido exige o endereço exato; arquivo não `.xlsx` ou com tamanho > 20 MB não casa; remetente não autenticado (`autenticacao: ''`) não casa; duas mensagens do mesmo tipo devolvem só a mais recente por `recebidaEm`.
- [ ] **Step 2:** rodar e ver falhar (módulo não existe).
- [ ] **Step 3:** implementar `server/anexosRegras.js` usando `remetenteAutenticado` de `server/emailsAnomalia.js` (passar `{ de, autenticacao }`). Domínio comparado como o script (`@dominio` no fim do endereço).
- [ ] **Step 4:** rodar `node --test tests/anexosRegras.test.ts`; Expected: todos passam.
- [ ] **Step 5:** commit `feat: regras dos anexos do e-mail`.

### Task 2: Memória e registro das entradas

**Files:**
- Create: `server/entradasEmail.js`
- Test: `tests/entradasEmail.test.ts`

**Interfaces:**
- Produces:
  - `prepararEntradas(db): db` (cria `entradas_email(id, tipo, chave, data_email, tentativas, resultado, erro, primeira_em, ultima_em, UNIQUE(tipo, chave))`)
  - `jaTratada(db, tipo, chave): boolean` (`resultado IN ('ok','ignorado')`, ou `erro` com `tentativas >= 3`)
  - `registrarTentativa(db, { tipo, chave, dataEmail, resultado, erro }, agora = new Date()): { tentativas: number }`
  - `estadoDasEntradas(db, regras, agora = new Date()): Array<{ tipo, ultimoOk: string|null, ultimaTentativa: string|null, resultado: string|null, erro: string|null, atrasado: boolean, diasSemChegar: number|null }>` (uma linha por tipo de `regras`; `atrasado` se `ultimoOk` mais velho que `prazoDias`, ou nunca)
  - `limitarErro(texto: string): string` (300 caracteres)

- [ ] **Step 1: testes:** registrar `erro` três vezes → `jaTratada` só na terceira; `ok` → `jaTratada` imediatamente; mesma chave em outro tipo é outra linha; `estadoDasEntradas` marca `atrasado` com `ultimoOk` de 4 dias para `faturamento` (prazo 3) e não para `precos` (prazo 8), e marca atrasado quando nunca houve; `erro` longo é cortado.
- [ ] **Step 2:** rodar e ver falhar. **Step 3:** implementar. **Step 4:** rodar; Expected: passam. **Step 5:** commit `feat: memória das entradas por e-mail`.

### Task 3: Entrega ao código existente

**Files:**
- Modify: `server/estoqueRoutes.js` (exportar `receberPrecos`), `server/abatimentosGmailRoutes.js` (exportar `receber` como `receberAbatimento`)
- Create: `server/anexosEntrega.js`
- Test: `tests/anexosEntrega.test.ts`

**Interfaces:**
- Consumes: `receberPrecos(banco: () => db, arquivo: Buffer)`, `receberAbatimento(db, tipo, arquivo, dataIso)`, `receberRelatorio(db, buffer, dataIso, nome)` (conferenciaFaturamento), `prepararAbatimentos`, `prepararCadastros`, `prepararConferencia`, `gravar` (emissorBanco).
- Produces: `entregarAnexo(tipo: string, buffer: Buffer, { dataEmail: Date, nome: string }, db = gravar()): { resultado: 'ok'|'ignorado', detalhe: object }` — `ignorado` quando a rota devolve `ignorada: true`; erros de validação do arquivo sobem com `.status` (a rodada os trata como `erro`).

- [ ] **Step 1: testes:** `titulos` com planilha válida (montar com `XLSX` como em `tests/abatimentosGmail.test.ts`) devolve `ok` e guarda; mesmo arquivo com data mais antiga devolve `ignorado`; buffer lixo em `precos` lança erro com `.status === 400`; tipo desconhecido lança.
- [ ] **Step 2:** rodar e ver falhar. **Step 3:** exportar as duas funções (sem mudar rotas) e implementar `entregarAnexo` com um `switch` por tipo. **Step 4:** rodar este arquivo e `tests/abatimentosGmail.test.ts`, `tests/precosGmail.test.ts`, `tests/estoqueRoutes.test.ts`; Expected: passam como antes. **Step 5:** commit `feat: entrega dos anexos do e-mail ao código existente`.

### Task 4: Ler anexos na caixa (IMAP)

**Files:**
- Modify: `server/gmailImap.js`
- Test: `tests/gmailAnexos.test.ts`

**Interfaces:**
- Produces:
  - `anexosDe(bodyStructure): Array<{ parte: string, nome: string, tamanho: number }>` (percorre `childNodes`; nome de `dispositionParameters.filename` ou `parameters.name`; só partes com disposição `attachment`) — exportada para teste.
  - Na caixa devolvida por `abrirCaixaImap`: `async anexosDesde(data: Date): Promise<Mensagem[]>` (campos de `Mensagem` da Task 1; mesmo `fetch` de `buscarDesde`) e `async baixarAnexo(mensagem: { uid: number }, parte: string, maxBytes: number): Promise<Buffer>` (PEEK, `readOnly`).

- [ ] **Step 1: testes de `anexosDe`:** árvore multipart com dois anexos e um corpo → só os anexos, com tamanho; nome em `parameters.name`; árvore sem anexo → `[]`.
- [ ] **Step 2:** rodar e ver falhar. **Step 3:** implementar `anexosDe` e os dois métodos (reusar a trava `getMailboxLock('INBOX', { readOnly: true })`). Os métodos de rede não têm teste automático; o plano de verificação é a Task 7.
- [ ] **Step 4:** rodar; Expected: passam. **Step 5:** commit `feat: ler anexos do Gmail em modo só leitura`.

### Task 5: A rodada

**Files:**
- Modify: `server/leitorGmail.js` (exportar `textoDoErro`), `server/config.js` (`GMAIL_PRECOS_REMETENTE`)
- Create: `server/anexosGmail.js`
- Test: `tests/anexosGmail.test.ts`

**Interfaces:**
- Consumes: `escolherAnexos`, `REGRAS` (Task 1); `jaTratada`, `registrarTentativa`, `estadoDasEntradas`, `limitarErro` (Task 2); `entregarAnexo` (Task 3); caixa de `abrirCaixaImap` (Task 4); `criarNotificacaoUmaVez`.
- Produces: `criarBuscadorDeAnexos({ db, usuario, senha, abrirCaixa, notificar, entregar = entregarAnexo, regras = REGRAS, precosRemetente = '', agora = () => new Date(), intervaloMs = 600000, limiteDaRodadaMs = 120000 })` → `{ rodarUmaVez(): Promise<void>, iniciar(), parar(), estado(): { ligado, ultimaVerificacao, ultimoErro } }`. `notificar({ titulo, mensagem, chave, equipes })`.

Comportamento de `rodarUmaVez`: sem `usuario`/`abrirCaixa` não faz nada e `estado().ligado === false`; abre a caixa, `anexosDesde(agora − maxDias)`, `escolherAnexos`, e para cada candidato não tratado: baixa (≤ 20 MB), chama `entregar`, registra `ok`/`ignorado`; erro vira `registrarTentativa(..., 'erro')`; no 3º erro notifica uma vez (`chave` = `anexo-erro-${tipo}-${chave}`); depois checa `estadoDasEntradas` e notifica atraso (`chave` = `anexo-atraso-${tipo}-${AAAA-MM-DD}` do dia, equipes `['administracao','ti']`). Sempre fecha a caixa. Erro de login/rede: guarda `ultimoErro` com `textoDoErro` e loga só quando muda.

- [ ] **Step 1: testes** com caixa falsa (padrão de `tests/leitorGmail.test.ts`): (a) um anexo de preços válido entra e a segunda rodada não reenvia; (b) autenticação ausente → nada entregue, nada registrado como `ok`; (c) falha de `entregar` nas 3 rodadas → três tentativas, um único aviso; (d) dois e-mails do mesmo tipo → só o mais recente é entregue; (e) tipo sem entrada além do prazo gera um aviso por dia (duas rodadas no mesmo dia → um aviso); (f) `anexosDesde` lançando erro → `estado().ultimoErro` preenchido sem a senha, caixa fechada, nenhuma exceção; (g) sem credenciais → `ligado === false` e nenhuma chamada à caixa.
- [ ] **Step 2:** rodar e ver falhar. **Step 3:** implementar (limite de tempo e anti-reentrada como em `criarLeitorGmail`). **Step 4:** rodar; Expected: passam. **Step 5:** commit `feat: rodada que busca os anexos do e-mail`.

### Task 6: Rotas e ligação no servidor

**Files:**
- Create: `server/entradasEmailRoutes.js`
- Modify: `server/index.js`
- Test: `tests/entradasEmailRoutes.test.ts`

**Interfaces:**
- Produces: `criarRouterEntradasEmail({ banco, buscador })` com `GET /` → `{ ligado, ultimaVerificacao, ultimoErro, tipos: estadoDasEntradas(...) }` e `POST /verificar` → roda `buscador.rodarUmaVez()` e devolve o mesmo corpo do GET.
- `index.js`: montar em `/api/gestao/entradas-email` ao lado de `usoDoDiscoRouter` (mesma proteção de Administração e TI); iniciar o buscador junto de `iniciarLeitorGmail()` (try/catch próprio), com `GMAIL_PRECOS_REMETENTE`.

- [ ] **Step 1: testes** (como `tests/estoqueRoutes.test.ts`): GET devolve uma linha por tipo; POST `/verificar` chama a rodada uma vez; usuário sem Administração/TI recebe 403 (conferir como `usoDoDisco` é protegido e reproduzir na montagem do teste).
- [ ] **Step 2:** rodar e ver falhar. **Step 3:** implementar e ligar. **Step 4:** rodar este arquivo e `npm run typecheck`; Expected: passam. **Step 5:** commit `feat: rotas e inicialização da busca de anexos`.

### Task 7: Tela e verificação com o Gmail de verdade

**Files:**
- Create: `src/screens/EntradasEmail.tsx`
- Modify: `src/screens/UsuariosScreen.tsx` (renderizar `<EntradasEmail />` junto de `<UsoDoDisco />`), `src/api.ts` só se `request` não bastar, `docs/` (nota curta em `docs/abatimentos-gmail.md` e `docs/estoque-gmail.md`: "o servidor busca preços e abatimentos; os scripts não são mais necessários")

**Interfaces:**
- Consumes: `GET /api/gestao/entradas-email`, `POST /api/gestao/entradas-email/verificar` (Task 6) via `request` de `src/api.ts`.

- [ ] **Step 1:** componente com uma linha por tipo (nome em português: Preços, AP´s, Posição de títulos, RA, Faturamento), último que entrou, última tentativa, resultado e erro; selo "atrasado"; botão "Verificar agora" (desabilitado enquanto roda); estados de carregando e erro como `UsoDoDisco`. Sem textos explicativos longos (preferência do usuário).
- [ ] **Step 2:** `npm run typecheck` e `npm run build`; Expected: sem erro.
- [ ] **Step 3 (verificação real, só leitura):** com a copia do banco de teste e as credenciais do Gmail do ambiente do usuário, rodar `rodarUmaVez` uma vez a partir de um script em `scratchpad` apontando para um banco **de teste**, e conferir que lista os anexos esperados e que nada no Gmail mudou. Se não houver credenciais na máquina, registrar que a verificação real fica para depois do deploy e dizer isso ao usuário.
- [ ] **Step 4:** rodar a suíte completa e comparar por nome com a base; Expected: nenhuma falha nova.
- [ ] **Step 5:** commit `feat: tela das entradas por e-mail e documentação`.
