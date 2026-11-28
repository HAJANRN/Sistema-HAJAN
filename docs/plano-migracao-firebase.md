# Plano de migração para o Firebase

Sistema HAJAN (Acompanhamento de entregas + Emissor de pedidos), hoje rodando no PC do escritório.
Este documento é só plano: nenhuma linha de código foi alterada para escrevê-lo.

> Situação em 27/11/2026: não existe `firebase.json` nem `.firebaserc` no repositório, e o conector
> do Firebase não conectou na sessão que pediu este plano. Nada foi criado no console.

## Decisões já tomadas pelo escritório (27/11/2026)

1. **A conta Google do escritório é Gmail comum** (sem Google Workspace, portanto sem Drive
   compartilhado).
2. **Ninguém precisa mais ver no `S:` as pastas que o sistema grava** (relatórios de anomalia,
   PDFs da `Pedidos Ped+`, `_clone_data`): tudo fica dentro do sistema, aberto pelo app.
3. **O escritório quer que o ERP exporte para o Google Drive**, ou seja, a opção (b) da seção 4:
   as pastas de origem passam a morar no Drive e a nuvem lê pela Drive API.

Consequências para o resto do plano:

- As saídas do sistema vão **só para o Cloud Storage**. Não há espelho de volta para o `S:` nem
  para o Drive, então o problema de a conta de serviço não ter cota no Drive **deixa de existir**:
  ela só precisa **ler** as pastas, e isso funciona com Gmail comum (pasta compartilhada com o
  e-mail da conta de serviço como Leitor).
- Não há ponte nossa no PC: a entrada dos arquivos é toda pela Drive API, o mesmo caminho da pasta
  de NF-e.
- Falta confirmar na prática que o ERP consegue gravar na pasta do Google Drive para computador
  (teste da Fase 0).

---

## 1. Como o sistema funciona hoje

Um único processo Node (`server/index.js`, express 5, porta 8787) faz tudo no PC do escritório:

- serve a interface compilada (`dist/`, PWA com service worker);
- expõe a API `/api/*`;
- vigia pastas do `S:` com `chokidar` (polling), lê planilhas/PDFs e grava num SQLite local;
- grava arquivos de volta no `S:` (anexos de anomalia, PDFs de pedido, clones);
- quem está fora entra pelo Tailscale (`100.x`) com um link de visita.

O navegador guarda tudo em IndexedDB (Dexie, `src/db`) e tem uma fila local de alterações
(`src/sync.ts`: `outbox` e `files`), então o app continua funcionando sem rede e envia depois.
Essa parte **não precisa mudar** na migração: ela só conversa com `/api/*` na mesma origem.

## 2. Mapa das dependências locais

### 2.1 Pastas de rede (`S:`) e pastas locais — `server/config.js`

| Constante | Caminho padrão | Quem usa | Leitura/escrita |
|---|---|---|---|
| `XLSX_DIRS` | `S:\FRIBOI\zzz Gestão Pedidos\@ Acompanhamento Pedido CXS`, `…\@@ ResumoSemanal CXS`, `…\@@ ResumoSemanal PÇS`, `S:\FRIBOI\Pedidos\CHQ` | `importer.js` (planilhas de pedido CXS/PÇS/CHQ/SPG) | só leitura |
| `PDF_DIRS` | `S:\FRIBOI\zzz Gestão Pedidos\Pedidos Ped+` + `PDF_LOCAL_DIR` | `importer.js` (lê PDFs de pedido), `emissorPedidos.js` (**grava** o PDF do pedido emitido) | leitura e escrita |
| `PDF_LOCAL_DIR` | `<projeto>\pedidos-pdf` | `emissorPedidos.js` (cópia local servida no download) | escrita |
| `CLONES_DIR` | `…\Pedidos Ped+\_clone_data` | `emissorPedidos.js` (JSON do pedido para clonar) | leitura e escrita |
| `CARTEIRA_DIR` | `S:\FRIBOI\financeiro\carteira clientes` | `emissorCarteira.js` (`CARTEIRA DE TERCEIRO*.xlsx`) | só leitura |
| `CREDITO_JSON` | `<projeto>\credito\decisao_credito.json` | `emissorCarteira.js` (média de compras) | só leitura |
| `FATURAMENTO_DIRS` | `S:\FRIBOI\zzz Gestão Pedidos\Dados de faturamento` | `billing.js` (exportação do ERP) | só leitura |
| `ANEXO_ROOT` | `S:\FRIBOI\infos relatorios` | `attachments.js` (`<ano>\Semana NN\Pedido … - cliente\`) | **escrita** (e apaga só o que ele mesmo gravou) |
| `SPOOL_DIR` | `<projeto>\data\anexos-fila` | `attachments.js` (fila quando o `S:` está fora) | escrita |
| `BACKUP_DIR` | `<projeto>\data\backups` | `emissorImportar.js` (`VACUUM INTO`, mantém 10) | escrita |
| `DB_FILE` | `data\hajan.db` (ou `data\expedicao.db`) | `store.js`, `emissor.js`, `emissorBanco.js`, `emissorImportar.js`, `emissorPedidos.js` | leitura e escrita |
| `VISITA_CHAVE_ARQUIVO`, `SENHA_ARQUIVO` | `data\chave-visita.txt`, `data\senha-admin.txt` | `config.js`, `acesso.js` | leitura e escrita |

Ponto importante: o sistema **não só lê** o `S:`. Ele escreve em três lugares que outras pessoas
abrem no Explorer: a pasta de relatórios de anomalia, a `Pedidos Ped+` (PDF do pedido emitido) e a
`_clone_data`. Qualquer opção de nuvem precisa decidir se essas saídas continuam aparecendo no `S:`.

### 2.2 Banco SQLite (`node:sqlite`)

- `store.js` abre `DatabaseSync` com WAL; tabelas `orders`, `deliveries`, `files`, `meta`,
  `distances`, `attachments`, `billing`, mais as `emissor_*` do Emissor.
- `emissor.js` e `emissorBanco.js` abrem **outras conexões** ao mesmo arquivo (leitura e escrita).
- As migrações são feitas na abertura (`ALTER TABLE … ADD COLUMN`, `billing_match_version`).
- O casamento do faturamento (`applyBilling`, ~400 linhas) lê **todos** os pedidos e entregas e faz
  joins/`IN (...)` — é um código fortemente relacional.
- Tabela `files` guarda `path + mtime + size` para saber se um arquivo mudou.

### 2.3 Vigias de pasta (`chokidar`) e tarefas de fundo

- `importer.js` `startWatch()`: polling de 15 s nas planilhas e de ≥60 s nos PDFs.
- `billing.js` `startBillingWatch()`: polling de 15 s no faturamento, com debounce de 2 s.
- `index.js`: `runScan()` na partida e a cada 10 min (`setInterval`); depois esvazia a fila de
  anexos, confere anexos apagados, ressincroniza o faturamento e calcula distâncias
  (`routing.js` → OSRM público `router.project-osrm.org`).

Estado que vive **só na memória** do processo e se perde num servidor sem estado:
`revision` (contador que o app usa para não baixar tudo de novo), `orphanPdfs`, estado de
varredura/faturamento, tentativas de login (`acesso.js`), fila de resumos em PDF
(`summaryQueue`), caches de distância e de imagens.

### 2.4 API express e acesso — `server/index.js` e `server/acesso.js`

- Cookies próprios assinados com HMAC: `expedicao_acesso` (link de visita, 30 dias) e
  `expedicao_admin` (senha, 12 h).
- Senha única (`usuario` padrão `admin`), hash scrypt em `data\senha-admin.txt`.
- `decidir()` usa o **IP** para saber se a pessoa veio pelo Tailscale (`100.64/10`).
- Com a senha definida, toda rota fora de `/health`, `/sessao`, `/entrada`, `/saida` exige
  `administracao` — na prática é **um login compartilhado** para todo mundo.
- Bloqueio de força bruta por IP, em memória (5 erros / 15 min).
- Upload de anexo é corpo bruto de até 25 MB (`ANEXO_MAX_BYTES`).
- Rotas que só fazem sentido no PC: `/api/servidor/reiniciar` (spawn/`servidor.cmd`),
  `lanUrl()`/`tunnelUrl()` no `/api/status`, `--open` com `start ""`.

### 2.5 Pasta de NF-e no Google Drive

- Todas as notas (XML + DANFE em PDF) já estão numa pasta do Google Drive.
- `server/parsers/notaFiscal.js` é puro: `lerXmlNota(conteudo)` e `lerDanfe(bytes, { nome })`
  aceitam bytes em memória, `agruparNotas()` junta XML+PDF+eventos por chave e
  `indiceDeNotas()` liga a nota do faturamento do ERP (número/série) ao arquivo.
  Só `lerDanfe` cai em `fs.readFileSync` se receber um caminho — com bytes não toca em disco.

## 3. Equivalentes no Firebase

| Hoje | No Firebase / Google Cloud | Observação |
|---|---|---|
| `express.static(dist)` | **Firebase Hosting** servindo `dist/` | Cabeçalhos `no-cache` para `sw.js`, `index.html` e `manifest.webmanifest` vão para o `firebase.json`; rewrite `**` → `/index.html` para o SPA. |
| `app.listen` no PC | **Cloud Run** (contêiner com o express atual), ligado ao Hosting por rewrite `/api/**` | Recomendado em vez de Cloud Functions: o express entra quase como está, dá para fixar 1 instância e a CPU pode ficar ligada para tarefas de fundo. Região `southamerica-east1` (São Paulo). |
| `setInterval` / `chokidar` | **Cloud Scheduler** chamando rotas internas, ou funções agendadas (`onSchedule`) e gatilhos do Storage (`onObjectFinalized`) | Detalhe na seção 4. |
| SQLite em `data\` | Fase 1: **SQLite + Litestream** no Cloud Run (1 instância) com réplica contínua no Cloud Storage. Fase 2: **Cloud SQL Postgres** (ou Firebase Data Connect, que é Postgres) | Ver 3.1. |
| Pastas que o sistema grava (`ANEXO_ROOT`, `Pedidos Ped+`, `_clone_data`, `pedidos-pdf`, `anexos-fila`) | **Cloud Storage** (bucket do Firebase), mantendo o mesmo desenho de caminhos como nome de objeto | A fila local `SPOOL_DIR` deixa de existir: o Storage está sempre no ar. Espelho de volta para o `S:`/Drive é opcional (seção 4). |
| `VACUUM INTO` em `data\backups` | Snapshots do Litestream / backups automáticos do Cloud SQL | |
| Senha única + cookies HMAC + Tailscale | **Firebase Authentication** (e-mail/senha ou Google) com *custom claims* `papel: administracao | operacao` | Ver 3.2. |
| Segredos em `data\*.txt` | **Secret Manager** / variáveis do Cloud Run | |
| OSRM público | Continua igual (chamada de saída do Cloud Run) | Ver riscos. |

### 3.1 Firestore ou continuar em SQL?

**Recomendação: continuar em SQL.** Firestore não é um bom destino para este banco:

- `store.js`, `emissor*.js` e o casamento do faturamento dependem de joins, `IN (...)`, `GROUP BY`,
  `ON CONFLICT`, transações com várias tabelas e varredura de todos os pedidos. Em Firestore isso
  vira reescrita completa, com risco alto de mudar o resultado do casamento ERP × pedido.
- O volume é pequeno (um escritório); o ganho de escala do Firestore não paga a reescrita.
- O app já resolve "tempo real" com o `revision` + polling de 30 s.

Caminho em duas etapas:

1. **SQLite + Litestream no Cloud Run** com `min-instances = max-instances = 1`. O arquivo vive no
   disco do contêiner e é replicado continuamente para um bucket; na partida é restaurado.
   Quase nenhuma mudança em `store.js`. Exige **uma única instância** (o SQLite não aceita dois
   servidores escrevendo) e deixa uma janela pequena de perda se o contêiner morrer entre uma
   réplica e outra (segundos).
2. **Postgres (Cloud SQL ou Data Connect)** quando der para portar as consultas: o SQL usado é
   quase todo compatível (`ON CONFLICT`, `COALESCE`, `NULLIF`); saem `PRAGMA`, `VACUUM INTO`,
   `DatabaseSync` síncrono vira cliente assíncrono (`pg`), o que mexe em todas as funções do
   `store.js`. Permite mais de uma instância e backup gerenciado. Custo mínimo de uma instância
   pequena do Cloud SQL é da ordem de dezenas de reais por mês.

Firestore pode entrar só como acessório, se um dia quiserem avisar o app em tempo real
(um documento `revisao/atual` que o app escuta), sem mover os dados.

### 3.2 Autenticação

O modelo atual depende de IP de rede (LAN × Tailscale) e não funciona na internet aberta.
Na nuvem, o endereço é público para qualquer pessoa, então:

- **Firebase Authentication** com uma conta por pessoa; o papel fica em *custom claim*
  (`administracao` para importação/ajustes, `operacao` para marcar entregas).
- O express ganha um middleware que valida o ID token com `firebase-admin`
  (`Authorization: Bearer …`) no lugar de `decidir()`/`papel()`; `ROTAS_ADMIN` continua igual,
  só que checando a claim.
- **Atenção ao Hosting:** em rewrites para Cloud Run/Functions, o Firebase Hosting **remove todos
  os cookies exceto um chamado `__session`**. Os cookies `expedicao_acesso`/`expedicao_admin`
  simplesmente não chegariam ao servidor. Por isso o token vai no cabeçalho (o `src/api` precisa
  mandar), ou, se preferirem cookie, ele tem que se chamar `__session`.
- O link de visita (`/api/visita?token=…`) vira convite: o escritório cria a conta da pessoa de fora
  (ou manda link de login por e-mail) e desativa quando quiser.
- O bloqueio de força bruta em memória sai; o Firebase Auth já limita tentativas.
  Opcional: App Check para dificultar chamadas que não vêm do app.
- Saem do código: Tailscale, `lanUrl`, `tunnelUrl`, `chave-visita.txt`, `senha-admin.txt`,
  `/api/servidor/reiniciar` (reiniciar é publicar nova revisão do Cloud Run).

## 4. Como os arquivos chegam na nuvem: duas opções

O importador hoje faz `readdirSync` + `statSync` + lê pelo caminho. Em qualquer opção, o primeiro
passo é criar uma camada "fonte de arquivos" (`listar`, `metadados`, `baixar`) com implementações
para pasta local (testes e PC), Cloud Storage e Google Drive. Os parsers (`orderXlsx`, `orderPdf`,
`faturamento`) recebem caminho; no começo basta baixar para `/tmp` e passar o caminho, sem mexer
neles. A tabela `files` passa a usar o identificador da fonte (objeto do Storage + `generation`/MD5,
ou `fileId` do Drive + `md5Checksum`/`modifiedTime`) no lugar de `path + mtime + size`.

### (a) Ponte no PC do escritório → Cloud Storage

Um programa pequeno no PC (pode reaproveitar a lógica do `chokidar` que já existe) vigia as pastas
do `S:` e envia cada arquivo novo/alterado para `gs://<bucket>/fontes/<pasta>/<arquivo>`.
No Storage, um gatilho `onObjectFinalized` (ou o Scheduler a cada poucos minutos) chama a
importação no Cloud Run. Para as saídas (anexos, PDF do pedido, clones), a ponte faz o caminho
inverso: baixa do bucket e grava no `S:` na pasta de sempre.

- **A favor:** o ERP continua exportando para o `S:` sem mudar nada; quem trabalha no Explorer
  continua vendo as mesmas pastas; dá para migrar pasta por pasta; reaproveita código.
- **Contra:** o PC continua sendo peça — se ele estiver desligado, o app fica no ar mas com dados
  parados; precisa de uma credencial no PC (conta de serviço com acesso só de escrita em
  `fontes/` e leitura em `saidas/`); é mais um programa para manter e monitorar; sincronização
  de mão dupla precisa de regra para apagar (hoje `removeMissingAttachments` apaga do sistema o que
  sumiu do `S:`).

### (b) Pastas de origem no Google Drive, lidas pela Drive API com conta de serviço

As pastas do `S:` passam a morar no Drive. O ERP exporta para a pasta sincronizada pelo
Google Drive para computador (ex.: `G:\…`). Na nuvem, uma função agendada usa a Drive API com uma
conta de serviço que recebeu acesso às pastas.

- **A favor:** nenhum programa nosso no PC; mesmo mecanismo da pasta de NF-e (um só jeito de ler);
  histórico de versões do Drive; `changes.list` com `pageToken` entrega só o que mudou.
- **Contra:**
  - Ainda depende de um PC com o Drive para computador sincronizando o que o ERP exporta — a "ponte"
    passa a ser do Google, não some.
  - É preciso testar se o ERP consegue gravar direto na unidade virtual do Drive (modo streaming)
    e como o Excel aberto/arquivos `~$` se comportam na sincronização.
  - **Escrita pela conta de serviço:** contas de serviço **não têm cota de armazenamento** no Drive.
    Elas leem pastas compartilhadas sem problema, mas não conseguem criar arquivos numa pasta de
    um "Meu Drive" comum (erro de cota). Para gravar anexos/PDFs no Drive é preciso um
    **Drive compartilhado** (só existe no Google Workspace) ou gravar com OAuth em nome da conta do
    escritório (token de atualização guardado no Secret Manager). Se a conta for Gmail comum, só a
    segunda saída funciona.
  - Muda o hábito das pessoas que hoje abrem o `S:`.

### Comparação

| Critério | (a) Ponte → Storage | (b) Drive API |
|---|---|---|
| Mudança no ERP / no trabalho do escritório | nenhuma | ERP passa a exportar para pasta do Drive |
| Código nosso no PC | sim (ponte) | não (Drive para computador) |
| PC desligado | dados param, app no ar | dados param, app no ar (se o ERP roda nesse PC) |
| Credencial fora da nuvem | chave da conta de serviço no PC | nenhuma no PC |
| Saídas voltando para o escritório | ponte grava no `S:` | API grava no Drive (exige Drive compartilhado ou OAuth do usuário) |
| Latência típica | segundos (gatilho do Storage) | minutos (intervalo do agendamento + sync do Drive) |
| Esforço | médio | médio, mais testes de sincronização |

**Decisão: opção (b), Drive API para tudo.** Com as decisões do escritório (seção "Decisões já
tomadas"), os dois maiores contras da (b) caem: não há saídas para gravar no Drive (vão só para o
Cloud Storage) e ninguém precisa continuar no `S:`. As pastas do ERP (`XLSX_DIRS`, `PDF_DIRS`,
`FATURAMENTO_DIRS`, `CARTEIRA_DIR`) e a pasta de NF-e passam a ser lidas do mesmo jeito.

Como fica:

- No PC do ERP, instalar o Google Drive para computador logado na conta Gmail do escritório e
  criar no Drive uma pasta por origem, com os mesmos nomes de hoje (ex.: `HAJAN/Dados de
  faturamento`, `HAJAN/@ Acompanhamento Pedido CXS`, …). O ERP passa a exportar para essas pastas.
  De preferência em modo **espelhar arquivos** (cópia real no disco), não streaming, para o ERP
  gravar num caminho normal.
- Compartilhar a pasta raiz `HAJAN` (e a de NF-e) com o e-mail da conta de serviço como **Leitor**.
- Na nuvem, uma função agendada (ex.: a cada 5 min) chama `changes.list` e importa só o que mudou,
  pela mesma camada "fonte de arquivos".
- Migração das pastas antigas: copiar uma vez o conteúdo atual do `S:` para o Drive (só o que o
  sistema ainda precisa reler — ver pergunta 7) e importar tudo.
- A opção (a) fica como plano B caso o teste mostre que o ERP não consegue gravar na pasta do Drive.

## 5. Leitura das NF-e do Google Drive (função agendada)

1. Compartilhar a pasta de notas com o e-mail da conta de serviço como **Leitor**.
2. Função agendada (`onSchedule`, ex.: a cada 15 min, região `southamerica-east1`, 1 GiB de
   memória por causa do `pdf-parse`):
   - na primeira vez, lista a pasta inteira (`files.list` com `'<pastaId>' in parents`, paginado,
     incluindo subpastas se houver) e guarda um `startPageToken`;
   - nas seguintes, `changes.list` a partir do token salvo e filtra o que é da pasta;
   - para cada `.xml`/`.pdf` (`ehArquivoDeNota`) novo ou com `md5Checksum` diferente, baixa os
     bytes (`files.get?alt=media`) e chama `lerXmlNota(texto)` ou `lerDanfe(bytes, { nome })`;
   - grava o resultado **por arquivo** numa tabela nova (ex.: `nf_arquivos`: `file_id`, `nome`,
     `md5`, `tipo`, `chave`, `resultado` JSON, `erro`) e reagrupa só as chaves afetadas com
     `agruparNotas()` numa tabela `notas_fiscais` (`chave`, `numero`, `serie`,
     `chave_de_casamento`, `xml_file_id`, `pdf_file_id`, `cancelada`, `dados` JSON).
     `agruparNotas` foi escrito para receber a lista inteira; aqui ele recebe os arquivos da chave.
3. No `GET /api/orders`, cada nota do faturamento (`billing.invoices[].number/series`) é ligada à
   nota fiscal por `indiceDeNotas()`; o app ganha o link para abrir o DANFE/XML por uma rota da API
   que repassa o arquivo do Drive (a conta de serviço lê; o usuário final não precisa de acesso
   ao Drive).
4. Notas `incompletas` (sem XML ou sem PDF) e `comErro` aparecem no painel de status, como os
   erros de importação aparecem hoje.

Arquivos apagados/movidos no Drive chegam como `removed`/`trashed` no `changes.list` e saem da
tabela.

## 6. Ajustes no código que a migração exige (resumo)

- `config.js`: tirar os padrões `S:\…`; caminhos viram prefixos de bucket/ids de pasta por
  variável de ambiente. `TZ=America/Sao_Paulo` no Cloud Run (o código usa hora local em
  `isoWeek`, `fmtDateTime` do resumo em PDF e datas de importação; o contêiner roda em UTC).
- `store.js`: `revision` deixa de ser só memória (guardar em `meta`), para não depender de o
  processo nunca reiniciar.
- `index.js`: tirar `alreadyRunning`, `--open`, `/api/servidor/reiniciar`, `lanUrl/tunnelUrl`;
  `startWatch`/`startBillingWatch`/`setInterval` viram rotas internas chamadas pelo Scheduler ou
  pelo gatilho do Storage (protegidas por OIDC do Scheduler, não pelo login de usuário).
- `attachments.js`: `place`/`uniqueIn`/`resolveWeekDir`/`resolveDeliveryDir` passam a trabalhar
  com objetos do Storage; `FolderUnavailable` e a fila local deixam de ser necessárias; o PDF de
  resumo é gerado em memória ou em `/tmp`.
- Upload de anexo: o limite do Cloud Run é 32 MiB por requisição e o Hosting corta em 60 s.
  25 MB passa, mas no 4G pode estourar o tempo. Melhor o navegador enviar direto ao Storage
  (SDK do Firebase Storage ou URL assinada) e avisar a API depois.
- `emissorPedidos.js`: PDF do pedido e clone JSON vão para o Storage; download vem do Storage.
- `emissorImportar.js`: backup antes da importação vira snapshot do Litestream/Cloud SQL.
- `src/api`: mandar o ID token do Firebase Auth; tela de login passa a ser a do Firebase Auth.

## 7. Etapas

**Fase 0 — Decisões e conta (sem código)**
Responder as perguntas que faltam da seção 9; criar o projeto Firebase no plano Blaze (necessário
para Cloud Run/Functions/Scheduler), região `southamerica-east1`, alerta de orçamento; medir o
tamanho das pastas do `S:`, do `data\hajan.db` e da pasta de NF-e e conferir se cabem nos 15 GB
grátis do Gmail. **Teste do ERP:** instalar o Google Drive para computador no PC do ERP e fazer uma
exportação de faturamento e uma planilha de pedido direto para a pasta do Drive; conferir se o
arquivo sobe inteiro e se o Excel aberto não gera conflito.

**Fase 1 — Autenticação**
Firebase Auth, contas por pessoa, claims, middleware no express, `src/api` com token.
Pode ser testado ainda no PC antes de qualquer nuvem.

**Fase 2 — API e interface na nuvem**
Dockerfile, Cloud Run (1 instância) com SQLite + Litestream, Hosting com rewrite `/api/**`,
cabeçalhos do service worker, segredos no Secret Manager, `TZ`. Copiar o `hajan.db` atual.
Neste ponto a nuvem ainda não recebe arquivos novos: serve para validar o app e o login.

**Fase 3 — Ingestão pelo Drive**
Camada "fonte de arquivos" com implementação Drive API; pastas do ERP criadas no Drive e
compartilhadas com a conta de serviço; ERP exportando para elas; função agendada com
`changes.list` chamando a importação de pedidos e faturamento; tabela `files` com chave nova
(`fileId` + `md5Checksum`). Comparar contagens (pedidos, entregas, faturamentos casados) com o
sistema do PC rodando em paralelo.

**Fase 4 — Saídas só no sistema**
Anexos/resumos de anomalia, PDF do pedido e clones no Cloud Storage, abertos pelo app. Sem espelho
para o `S:` nem para o Drive; somem a fila local (`SPOOL_DIR`), `flushQueue` e
`removeMissingAttachments`. Copiar uma vez para o Storage o que já existe hoje em
`infos relatorios`, `Pedidos Ped+`/`pedidos-pdf` e `_clone_data`, para o histórico continuar
aparecendo no app.

**Fase 5 — NF-e**
Conta de serviço com leitura na pasta do Drive, função agendada, tabelas `nf_arquivos`/`notas_fiscais`,
link da nota no pedido.

**Fase 6 — Virada**
Uma ou duas semanas com os dois sistemas lado a lado; marcar entregas só na nuvem a partir de um
dia combinado; o PC fica só com o ERP e o Google Drive para computador; servidor local desligado,
mas guardado como plano B.

**Fase 7 (opcional) — Postgres**
Portar `store.js`/`emissor*.js` para Cloud SQL ou Data Connect e liberar mais de uma instância.

## 8. Riscos

- **SQLite numa instância só:** se alguém subir `max-instances` acima de 1, o banco corrompe ou
  diverge. Travar na configuração e documentar. Pequena janela de perda entre réplicas do Litestream.
- **Cookies cortados pelo Hosting** (só `__session` passa): sem trocar a autenticação, ninguém
  consegue entrar.
- **Sistema exposto na internet:** hoje está atrás da rede/Tailscale. A biblioteca `xlsx` 0.18.5
  (versão do npm) tem vulnerabilidades conhecidas com planilhas maliciosas; importação só por
  administrador e, de preferência, atualizar para a distribuição oficial do SheetJS.
- **O PC continua sendo um ponto de falha para dados novos:** o ERP e o Google Drive para
  computador rodam nele. A diferença é que o app em si não cai mais com o PC.
- **ERP gravando na pasta do Drive:** se o ERP não conseguir, ou se a sincronização subir arquivo
  pela metade/com conflito, cai-se no plano B (ponte, opção a). Por isso o teste da Fase 0.
- **Cota de 15 GB do Gmail:** as exportações do ERP e as NF-e passam a ocupar o Drive da conta do
  escritório (a cota é dividida com Gmail e Fotos). Medir antes e, se precisar, contratar
  Google One ou apagar exportações antigas depois de importadas.
- **Conta de serviço sem cota no Drive:** resolvido pela decisão de não gravar nada no Drive; se um
  dia quiserem gravar lá, com Gmail comum só funciona com OAuth da conta do escritório.
- **Tudo só dentro do sistema:** os relatórios de anomalia e PDFs deixam de existir em pasta do
  escritório. Se o app ficar fora do ar, ninguém os acessa; manter backup do bucket (versão de
  objetos ou cópia periódica).
- **Fuso horário:** sem `TZ`, semanas de pasta de anomalia e horários no PDF saem em UTC.
- **Limites de upload/tempo** (32 MiB, 60 s pelo Hosting).
- **OSRM público** tem limite de uso e não garante disponibilidade; com o IP do Google pode ser
  bloqueado. Alternativa: manter o cache em `distances` e aceitar falhas, ou usar um serviço pago.
- **Dados de clientes e NF-e (CNPJ, valores) na nuvem:** acesso só com conta, regras do Storage
  fechadas (`allow read, write: if false` para o cliente, tudo passa pela API), logs sem dados
  pessoais.
- **Custos:** baixos para o volume de um escritório, mas o Cloud Run com instância sempre ligada e
  um eventual Cloud SQL cobram por mês mesmo parados. Alerta de orçamento desde a Fase 0.
- **Duas fontes da verdade durante a transição:** marcações de entrega feitas no PC e na nuvem ao
  mesmo tempo se perdem; precisa de data de virada clara.

## 9. Perguntas para o escritório

1. ~~A conta Google do escritório é Gmail comum ou Google Workspace?~~ **Respondida: Gmail comum.**
2. ~~Quem precisa continuar vendo no `S:` as pastas que o sistema grava?~~ **Respondida: ninguém;
   tudo fica no sistema.**
3. ~~O ERP consegue exportar para uma pasta do Google Drive?~~ **Respondida: o escritório quer que
   sim** — falta o teste prático da Fase 0. Ainda falta saber: o ERP roda no mesmo PC do servidor
   atual?
4. O PC do escritório fica ligado direto (inclusive fim de semana)? Aceitam que dados novos só
   entrem com ele ligado?
5. Login: uma conta por pessoa (recomendado) ou continuar com um login compartilhado? Quem é
   administrador? Os de fora entram com Google ou e-mail/senha?
6. De onde vem o `credito\decisao_credito.json` e com que frequência é atualizado?
7. Qual o tamanho aproximado da pasta de NF-e e quantas notas por mês? Tem subpastas (por mês/ano)?
8. Quanto de atraso é aceitável entre o ERP exportar e o app mostrar (segundos, 5 min, 15 min)?
9. Orçamento mensal aceitável para a nuvem (ex.: até R$ 50, até R$ 200)? Define SQLite + Litestream
   × Cloud SQL.
10. Os outros sistemas/pessoas que leem o `hajan.db` ou as pastas diretamente (planilhas, scripts
    Python) existem? Eles deixariam de enxergar o banco local.
