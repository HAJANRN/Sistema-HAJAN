# PDFs das instruções JBS pelo Gmail — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PDF de instrução que o Leandro responde no Gmail da equipe aparece em Novo pedido → Instruções fechadas como "PDF chegou HH:MM", com Carregar.

**Architecture:** Um Apps Script na conta da equipe salva os anexos numa pasta do Drive. O servidor lista essa pasta com a conta de serviço que já lê as notas (`criarCliente` de `server/driveNotas.js`). Ele guarda cada PDF no banco e separa o PDF em uma entrada por instrução. As rotas do JBS juntam isso à lista de instruções. A montagem continua a mesma do envio manual, que passa a aceitar a instrução escolhida.

**Tech Stack:** Node (express, node:sqlite, node:test), React/TS, Google Apps Script.

**Spec:** `docs/superpowers/specs/2026-12-04-instrucoes-gmail-design.md`

## Global Constraints
- Nada de pacote npm novo; Drive via REST com o `criarCliente` existente (escopo `drive.readonly`).
- Variável nova: `FRIBOI_DRIVE_INSTRUCOES_PASTA`; reusa `FRIBOI_DRIVE_CREDENCIAIS` e `FRIBOI_DRIVE_INTERVALO_MIN` (padrão 15, mínimo 5). Sem a pasta, módulo desligado.
- Nenhum id de pasta, e-mail, token ou dado real de cliente no repositório; testes com dados fictícios.
- Janela de 60 dias (a mesma da lista de instruções) para guardar PDFs.
- Nada gera pedido sozinho: Carregar só preenche o formulário.
- Script do Gmail: só lê; filtro `from:` (lista `REMETENTES`) + assunto com instrução + anexo PDF, `newer_than:14d`; gatilho de 10 min.
- Texto da tela em português, no tom atual ("PDF chegou HH:MM", "Procurar agora", "Recebidos sem instrução na lista").
- Fluxo de PR do projeto: branch a partir de `origin/acompanhamento`, `npm test` e `npx tsc --noEmit -p .` verdes antes de cada commit.

## Review Focus
1. **PDF que não é instrução** (boleto, nota) vindo do Leandro → fica com `erro` e aparece como aviso; nunca some. Teste na Tarefa 2.
2. **O mesmo PDF salvo duas vezes na pasta** (reenvio igual) → uma entrada só (por hash do conteúdo). Teste na Tarefa 2.
3. **Falha ao baixar um arquivo no meio da leitura** → esse arquivo não é gravado e volta na próxima rodada; os outros entram. Teste na Tarefa 2.
4. **Arquivo com mais de 60 dias ainda na pasta** → não é baixado de novo depois da limpeza (a listagem já filtra pela data). Teste na Tarefa 2.
5. **Drive não configurado** → a lista de instruções funciona como hoje, o "Procurar agora" some e a rota de procura responde 400 com mensagem clara. Teste na Tarefa 3.

---

### Tarefa 1: Montar cada instrução de um PDF

**Files:**
- Modify: `server/emissorJbsMontagem.js` (`montarPedidoInstrucao`, linha ~403)
- Modify: `server/emissorJbs.js` (rota `POST /jbs/instrucao`, linha ~420)
- Modify: `src/api.ts` (`emissorJbsInstrucao`), `src/emissor/tipos.ts`, `src/screens/emissor/ImportarJbs.tsx` (`ler`, linha ~410)
- Create: `tests/jbsPdf.ts` (move para cá `Trecho`, `montarPdf`, `paginaPedido`, `Dados`, `pedidoNosso`, `pedidoOutroRep`, `cadastro` de `tests/pedidoJbs.test.ts`, exportados; o teste antigo passa a importar daqui)
- Test: `tests/pedidoJbs.test.ts`

**Interfaces:**
- Produces:
  - `instrucoesDoPdf(pedidos): { instrucao: string; instFilial: string }[]`. Cada par (instrucao, inst_filial) vem uma vez, na ordem em que aparece. Cargas sem instrução ficam de fora.
  - `montarPedidoInstrucao(cadastro, pedidos, escolha?: { instrucao: string; instFilial: string })`
    - Sem `escolha`, o comportamento é o de hoje, incluindo o aviso "O PDF tem mais de uma instrução…".
    - Com `escolha`, monta só essa instrução. Não dá o aviso de "mais de uma". Também não avisa "Pedido JBS … não é desta instrução" para pedido que pertence a outra instrução do mesmo PDF.
    - Devolve `null` se a escolha não está no PDF.
  - `montarTodasInstrucoes(cadastro, pedidos)` devolve um montado por item de `instrucoesDoPdf`.
  - Em `emissorJbs.js`: `async function completarMontado(montado)` acrescenta `status`, `naLista` e `numero`, como a rota faz hoje. A Tarefa 3 reusa.
  - `POST /jbs/instrucao` responde `{ encontrado: boolean, montadas: InstrucaoMontadaJbs[] }`.
  - TS: `api.emissorJbsInstrucao(arquivo): Promise<{ encontrado: boolean; montadas: InstrucaoMontadaJbs[] }>`.

- [ ] **Passo 1: Extrair o helper de PDF.** Mova os geradores para `tests/jbsPdf.ts`. Rode `npm test` e confira que tudo continua passando (156/156).
- [ ] **Passo 2: Escrever o teste que falha.**

```ts
test('PDF com duas instruções: lista as duas e monta cada uma sem avisos da outra', () => {
  const pedidos = extrairPedidos(montarPdf([
    paginaPedido(pedidoNosso),
    paginaPedido({ ...pedidoNosso, numero: '80000009', instrucao: '90000002', instFilial: '500002' }),
  ]));
  assert.deepEqual(instrucoesDoPdf(pedidos), [
    { instrucao: '90000001', instFilial: '500001' },
    { instrucao: '90000002', instFilial: '500002' },
  ]);
  const segunda = montarPedidoInstrucao(cadastro, pedidos, { instrucao: '90000002', instFilial: '500002' });
  assert.equal(segunda.instrucao, '90000002');
  assert.equal(segunda.entregas.length, 1);
  assert.ok(!segunda.avisos.some((a: string) => /mais de uma instrução|não é desta instrução/.test(a)));
  assert.equal(montarPedidoInstrucao(cadastro, pedidos, { instrucao: '1', instFilial: '1' }), null);
  assert.deepEqual(montarTodasInstrucoes(cadastro, pedidos).map((m: { instrucao: string }) => m.instrucao), ['90000001', '90000002']);
});
```

- [ ] **Passo 3: Rodar e ver falhar.** `node --test tests/pedidoJbs.test.ts`. Esperado: FAIL porque `instrucoesDoPdf` não existe.
- [ ] **Passo 4: Implementar** as três funções em `emissorJbsMontagem.js`. A contagem de hoje continua sendo o caminho sem `escolha`.
- [ ] **Passo 5: Rota e tela do envio manual.**
  - A rota usa `montarTodasInstrucoes` e `completarMontado`, e responde `{ encontrado: montadas.length > 0, montadas }`.
  - Em `ler`, cada item de `montadas` vira um `Enviada` com o mesmo `arquivo`.
  - Com `encontrado: false`, continua o aviso de hoje.
- [ ] **Passo 6: Verificar.** `npm test` e `npx tsc --noEmit -p .` passam.
- [ ] **Passo 7: Commit.** Mensagem: `feat(jbs): PDF com várias instruções monta uma por instrução`.

---

### Tarefa 2: Ler os PDFs da pasta do Drive

**Files:**
- Create: `server/driveInstrucoes.js`
- Test: `tests/driveInstrucoes.test.ts`

**Interfaces:**
- Consumes:
  - `lerCredenciais` e `criarCliente` de `driveNotas.js`. Do cliente, só o `arquivosEm([pastaId], desde)` e o `baixar(id)`.
  - `gravar` de `emissorBanco.js`.
  - `extrairPedidos` e `instrucoesDoPdf` (Tarefa 1).
- Produces:
  - `prepararTabelasInstrucoes(db)`, idempotente. Cria:
    - `emissor_instrucoes_pdf`: `drive_id TEXT PRIMARY KEY`, `nome`, `recebido_em` (o `createdTime` do Drive), `hash`, `pdf BLOB`, `erro`, `duplicado INTEGER DEFAULT 0`, `lido_em`.
    - `emissor_instrucoes_recebidas`: `(drive_id, instrucao, inst_filial)` como PK.
    - `drive_instrucoes_meta`: `(chave PK, valor)`.
  - `async sincronizarInstrucoes(cliente, pastaId, { db, lerInstrucoes = (pdf) => instrucoesDoPdf(extrairPedidos(pdf)), agora = () => Date.now(), log })` devolve `{ vistos, novos, instrucoes, erros, duplicados }`.
  - `recebidasPorInstrucao(db)` devolve um `Map<'instrucao|instFilial', { driveId, nome, recebidoEm }>`. Fica o `recebido_em` mais novo e entram só os não duplicados.
  - `recebidosComErro(db)` devolve `{ driveId, nome, recebidoEm, erro }[]`.
  - `pdfRecebido(driveId, db)` devolve `Buffer | null`.
  - Serviço:
    - `iniciarInstrucoesDrive({ log })`: na partida, `setTimeout` de 8 s; depois `setInterval` com o intervalo das notas, `unref`.
    - `sincronizarInstrucoesAgora({ log })`: mesmo padrão do `sincronizarAgora` das notas. Lança 400 quando o módulo não está configurado.
    - `situacaoInstrucoesDrive()` devolve `{ configurado, sincronizando, erro, ultima, resumo }`.
- Regras:
  - Lista só PDFs, com `desde` = agora − 60 dias.
  - Baixa só os `drive_id` que ainda não estão na tabela. Ao baixar:
    - Grava o PDF e as instruções numa transação.
    - Se `lerInstrucoes` lança erro, grava com `erro` = "não consegui ler o PDF".
    - Se não acha instrução, grava com `erro` = "não achei instrução JBS neste PDF".
    - Se o hash já existe em outro `drive_id`, grava com `duplicado = 1`, sem BLOB e sem instruções.
    - Se o download falha, não grava nada e conta em `erros`.
  - Ao fim de cada rodada, apaga as linhas com `recebido_em` de mais de 60 dias, nas duas tabelas.

- [ ] **Passo 1: Escrever os testes que falham.** Use um cliente falso no estilo do `driveFalso` de `tests/driveNotas.test.ts`, com `lerInstrucoes` falso que lê o conteúdo como JSON. Assim os testes não dependem de PDF.
  - Teste `'lê a pasta: uma entrada por instrução, erro para PDF sem instrução, e não baixa de novo'`. Três arquivos: A com 2 instruções, B ilegível (lança erro) e C sem instrução. Esperado:
    - Resumo `{ vistos: 3, novos: 3, instrucoes: 2, erros: 0, duplicados: 0 }`.
    - `recebidasPorInstrucao` tem as 2 chaves.
    - `recebidosComErro` tem B e C, com as mensagens exatas.
    - Uma segunda rodada não baixa nada (lista de baixados igual).
  - Teste `'mesmo conteúdo em dois arquivos vira uma entrada só'`: o segundo fica `duplicado`, `recebidosComErro`/`recebidasPorInstrucao` não o mostram e o resumo diz `duplicados: 1`.
  - Teste `'falha ao baixar não grava; a próxima rodada tenta de novo'`: `baixar` lança na 1ª vez para um id. Esperado: `erros: 1`, sem linha desse id; na 2ª rodada, `novos: 1`.
  - Teste `'mesma instrução em dois PDFs: vale o mais novo'`: `recebidasPorInstrucao` aponta para o arquivo com `createdTime` maior.
  - Teste `'só pede ao Drive os últimos 60 dias e apaga o que passou disso'`:
    - O `desde` recebido por `arquivosEm` é `agora − 60 dias` em ISO.
    - Uma linha inserida com `recebido_em` de 61 dias atrás some depois da rodada.
  - Teste `'pdfRecebido devolve os bytes guardados'`.
- [ ] **Passo 2: Rodar e ver falhar.** `node --test tests/driveInstrucoes.test.ts`. Esperado: FAIL porque o módulo não existe.
- [ ] **Passo 3: Implementar** `server/driveInstrucoes.js`, com o hash em `crypto.createHash('sha256')` e o mesmo padrão de `estado` do `driveNotas.js`.
- [ ] **Passo 4: Verificar.** `npm test` passa.
- [ ] **Passo 5: Commit.** Mensagem: `feat(jbs): lê PDFs de instrução de uma pasta do Drive`.

---

### Tarefa 3: Rotas e ligação no servidor

**Files:**
- Modify: `server/emissorJbs.js` (rotas `/jbs/instrucoes`, novas rotas)
- Modify: `server/index.js` (importar e chamar `iniciarInstrucoesDrive()` logo depois de `iniciarNotasDrive()`, linha ~650; o arquivo usa LF)
- Test: `tests/pedidoJbs.test.ts` ou novo `tests/instrucoesRecebidas.test.ts` com `montarApi()` de `tests/helpers.ts`

**Interfaces:**
- Consumes: Tarefa 2 (`recebidasPorInstrucao`, `recebidosComErro`, `pdfRecebido`, `prepararTabelasInstrucoes`, `sincronizarInstrucoesAgora`, `situacaoInstrucoesDrive`) e Tarefa 1 (`montarPedidoInstrucao` com escolha, `completarMontado`).
- Produces:
  - `GET /api/emissor/jbs/instrucoes` responde `{ instrucoes, recebidosForaDaLista, recebidosComErro, drive }`:
    - `instrucoes`: os itens de hoje, mais `recebido: { driveId, nome, recebidoEm } | null`.
    - `recebidosForaDaLista`: `{ driveId, nome, recebidoEm, instrucao, instFilial }[]`.
    - `recebidosComErro`: `{ driveId, nome, recebidoEm, erro }[]`.
    - `drive`: `{ configurado, sincronizando, erro, ultima }`.
    - Se as tabelas não existem, as listas vêm vazias.
  - `GET /api/emissor/jbs/instrucao-recebida/:driveId?instrucao=&instFilial=`:
    - Responde o `InstrucaoMontadaJbs` (com `encontrado: true`) montado do PDF guardado.
    - 404 `{ error: 'PDF recebido não encontrado' }` se não há BLOB, ou se a instrução não está nele.
  - `POST /api/emissor/jbs/sincronizar-instrucoes` responde `{ ok: true, emAndamento, resumo, drive }`, ou 400 com `'PDFs de instrução do Drive não configurados neste servidor'`.

- [ ] **Passo 1: Escrever os testes que falham.** Com `montarApi()`, abra `api.db`, chame `prepararTabelasInstrucoes` e insira:
  - um PDF fictício montado com `tests/jbsPdf.ts` (instruções 90000001/500001 e 90000002/500002);
  - um registro com erro.

  Testes:
  - `'lista de instruções mostra os PDFs recebidos, os de fora da lista e os com erro'`:
    - `recebidosForaDaLista` contém as duas instruções; a base copiada não tem essas instruções fictícias na lista.
    - `recebidosComErro` tem o registro com erro.
    - `drive.configurado === false`.
  - `'carregar PDF recebido monta a instrução escolhida'`:
    - `GET …/instrucao-recebida/<id>?instrucao=90000002&instFilial=500002` responde 200 com `instrucao: '90000002'`.
    - Com uma instrução que não está no PDF, 404.
    - Com um id que não existe, 404.
  - `'procurar agora sem Drive configurado responde 400'`.
- [ ] **Passo 2: Rodar e ver falhar.** Esperado: 404 nas rotas novas e campos ausentes na lista.
- [ ] **Passo 3: Implementar** as rotas e a chamada em `index.js`.
- [ ] **Passo 4: Verificar.** `npm test` passa.
- [ ] **Passo 5: Commit.** Mensagem: `feat(jbs): rotas dos PDFs de instrução recebidos`.

---

### Tarefa 4: Tela — "PDF chegou", Carregar e Procurar agora

**Files:**
- Modify: `src/emissor/tipos.ts`:
  - `InstrucaoJbs.recebido?: RecebidoJbs | null`;
  - novo `RecebidoJbs { driveId; nome; recebidoEm; instrucao?; instFilial?; erro? }`;
  - novo `ListaInstrucoesJbs`.
- Modify: `src/api.ts`:
  - `emissorJbsInstrucoes` passa a ter o tipo `ListaInstrucoesJbs`;
  - `emissorJbsInstrucaoRecebida(driveId, instrucao, instFilial)`;
  - `emissorJbsSincronizarInstrucoes()`.
- Modify: `src/screens/emissor/ImportarJbs.tsx` (`Instrucoes`, `TabelaInstrucoes`), `src/moderno.css`.

**Interfaces:**
- Consumes: as rotas da Tarefa 3.
- Comportamento:
  - Coluna "PDF" na `TabelaInstrucoes`: "PDF chegou HH:MM" (hora local do `recebidoEm`; outro dia: "PDF chegou DD/MM HH:MM") e um botão **Carregar**. Sem PDF: "—".
  - A situação não muda por causa do PDF.
  - O resumo do `<details>` ganha "· N PDF(s) chegaram" quando há instruções com `recebido` e sem pedido gerado.
  - Carregar chama `emissorJbsInstrucaoRecebida`. O resultado entra em `enviadas` como no envio manual (`arquivo` = nome do PDF), com a mesma regra de substituição por instrução. Depois a tela rola até o quadro.
  - Se houver itens fora da lista, aparece a seção "Recebidos sem instrução na lista": uma linha por item (instrução, Inst. Filial, "chegou HH:MM", Carregar).
  - Para cada PDF com erro, uma linha `.alert` "nome: erro".
  - O botão "Procurar agora" só aparece com `drive.configurado`. Ele chama a sincronização, depois recarrega a lista, e mostra `drive.erro` se houver.

- [ ] **Passo 1: Implementar.** `npx tsc --noEmit -p .` passa e `npm run build` gera sem erro.
- [ ] **Passo 2: Verificar na cópia local.**
  - Suba a instância de teste (porta 8799).
  - Insira na base da cópia, com `prepararTabelasInstrucoes`, um PDF fictício e um com erro.
  - Abra Novo pedido → Instruções fechadas.
  - Confira:
    - a etiqueta e o Carregar;
    - a seção "Recebidos sem instrução na lista";
    - o aviso de erro;
    - que o Carregar preenche o formulário;
    - que "Procurar agora" não aparece (Drive local não configurado).
  - Tire screenshot e pare a instância.
- [ ] **Passo 3: Commit.** Mensagem: `feat(jbs): tela mostra PDFs de instrução recebidos`.

---

### Tarefa 5: Script do Gmail e guia de instalação

**Files:**
- Create: `scripts/apps-script/instrucoes-gmail.gs`
- Create: `docs/instrucoes-gmail.md`

**Interfaces:**
- `CONFIG = { PASTA_ID: '', REMETENTES: [], ASSUNTO: 'instrução OR instrucao OR instruções', DIAS: 14 }`. Vazios no repositório.
- `salvarInstrucoes()`:
  - Se `PASTA_ID` ou `REMETENTES` estiver vazio, lança erro claro.
  - Busca com `GmailApp.search('from:(a OR b) has:attachment filename:pdf subject:(…) newer_than:14d')`.
  - Para cada mensagem cujo `getFrom()` contém um dos remetentes e cujo id não está em `PropertiesService.getScriptProperties()` (chave `processadas`, JSON com os últimos 1000 ids):
    - salva cada anexo `application/pdf` ou `.pdf` em `DriveApp.getFolderById(PASTA_ID)`, com o nome `AAAA-MM-DD HHmm - <nome>` (data da mensagem, fuso do script);
    - guarda o id da mensagem;
    - põe o rótulo `HAJAN/instrucao-salva` na conversa.
  - Não apaga, não move e não responde e-mail.
- `instalar()`: remove gatilhos antigos de `salvarInstrucoes` e cria `ScriptApp.newTrigger('salvarInstrucoes').timeBased().everyMinutes(10)`.
- O guia (português, passo a passo):
  1. Criar a pasta no Drive da equipe e compartilhar como Leitor com o `client_email` da conta de serviço (o mesmo das notas; aparece em `/api/notas/situacao` → `contaServico`).
  2. Abrir script.google.com com a conta da equipe, colar o arquivo e preencher `PASTA_ID` e `REMETENTES` ali, não no GitHub.
  3. Rodar `instalar` e autorizar.
  4. No Railway, criar `FRIBOI_DRIVE_INSTRUCOES_PASTA` com o id da pasta.
  5. Testar com um e-mail e "Procurar agora".

  Inclui também o que o script lê e não faz, e como desligar (apagar o gatilho).

- [ ] **Passo 1: Escrever o script e o guia.**
- [ ] **Passo 2: Conferir.**
  - `node --check` não serve para `.gs`. Em vez dele, rode `node -e "new Function(require('fs').readFileSync('scripts/apps-script/instrucoes-gmail.gs','utf8'))"`; ele deve sair sem erro de sintaxe.
  - Com `git grep -nE '@|[0-9A-Za-z_-]{25,}' -- scripts/apps-script docs/instrucoes-gmail.md`, confira que não há e-mail nem id real.
- [ ] **Passo 3: Commit.** Mensagem: `docs(jbs): script do Gmail e guia para PDFs de instrução`.

---

## Depois das tarefas
- PR único `feat/instrucoes-gmail` para `acompanhamento`, com o spec e este plano. Merge só com o sim do usuário.
- Instalação feita pelo usuário: o script, a pasta compartilhada e a variável no Railway. Depois, conferir no log do Railway a primeira leitura.
