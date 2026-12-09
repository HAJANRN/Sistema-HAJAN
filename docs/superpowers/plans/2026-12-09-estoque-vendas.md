# Estoque disponível na guia Vendas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A planilha "Disponibilidade Congelado" que chega por e-mail aparece sozinha na guia Vendas, com busca e botão para copiar a lista para o cliente.

**Architecture:** Um Apps Script no Gmail da equipe envia o anexo `.xlsb` a uma rota protegida por token; o servidor lê só a aba `DISPONIBILIDADE GERAL` com a lib `xlsx` (já no projeto), guarda numa tabela SQLite e a tela de Vendas consulta `GET /api/estoque`. Envio manual usa o mesmo leitor, com o login das pessoas.

**Tech Stack:** Node (`node:sqlite`, express), `xlsx` 0.18, React/TypeScript, Apps Script, `node --test tests/*.test.ts`.

**Spec:** `docs/superpowers/specs/2026-12-09-estoque-vendas-design.md`

## Global Constraints

- Branch novo a partir de `origin/acompanhamento` (a cópia de trabalho está em `feat/vendas-ux`, atrasada), em `C:\Users\Trabalho\HAJAN-git\Sistema-HAJAN`; git é `%LOCALAPPDATA%\Programs\MinGit\cmd\git.exe`.
- Token próprio `FRIBOI_TOKEN_ESTOQUE`, 32+ caracteres; sem a variável a rota do script responde 404; cabeçalho `x-token-estoque`; comparação em tempo constante (como `tokenConfere` em `server/sincronia.js`).
- Arquivo até 64 MB (`MAX_ARQUIVO` em `server/sincronia.js`); ler só a aba `DISPONIBILIDADE GERAL`.
- Só unidade AFT, como na aba; guardar planilhas dos últimos 7 dias; a tela mostra a mais recente.
- Só consulta: nada baixa estoque nem bloqueia venda.
- Remetente do e-mail: `liberato@friboi.com.br`; rótulo do Gmail `HAJAN/estoque-enviado`; o script só lê (não apaga, não move, não responde).
- Segredos (token, URL) só no `CONFIG` preenchido dentro do Apps Script, nunca no GitHub.
- Textos da tela em português simples, como o restante de Vendas.

## Review Focus

- Planilha sem a aba `DISPONIBILIDADE GERAL`, vazia ou que não é xlsb: erro 400 claro e o estoque anterior continua valendo.
- Data da planilha ilegível ou ausente: recusa, não grava com a data de hoje.
- Planilha mais antiga que a já guardada: não substitui a atual.
- O Google reenviar o mesmo e-mail (script repetido): envio idempotente, mesma data não duplica linhas.
- Token ausente, errado ou variável não configurada: 401/404 e o conteúdo enviado nunca aparece no registro.
- "Copiar lista" ignora itens com disponibilidade zero ou negativa e funciona com nomes que têm vírgula, aspas ou acento.
- Planilha que não é de hoje: aviso visível na tela.

---

### Task 1: Leitor da planilha

**Files:**
- Create: `server/estoqueDisponivel.js`
- Test: `tests/estoqueDisponivel.test.ts`

**Interfaces:**
- Produces: `lerPlanilhaEstoque(arquivo: Buffer): { data: string /* AAAA-MM-DD */, unidade: string, itens: ItemEstoque[] }` e o tipo `ItemEstoque = { codigo: string, descricao: string, disponibilidade: number, estoquePronto: number, carteiraAlocada: number, reprocesso: number, producaoPrevista: number }`. Erros: `Error` com `status = 400`.

- [ ] **Step 1: Failing tests** — o teste monta um `.xlsb` pequeno com `XLSX.write(wb, { type: 'buffer', bookType: 'xlsb' })` imitando a aba real (linhas: `Data da Disponibilidade | 10/12/2026`, `Empresa | AFT`, cabeçalho `Produto Código | Descrição Produto | Disponibilidade | Estoque Chão (Kg) | Estoque Pronto | Carteira Alocada | Reprocesso | Prod. Prev Sem Atual`, dois produtos, linha `Total Geral`). Testes: `lê data, unidade e itens da aba geral` (data `2026-12-10`, unidade `AFT`, 2 itens, `codigo` `'121'`, `disponibilidade` 16712.118); `para no Total Geral`; `aceita número como texto e célula vazia como zero`; `recusa arquivo sem a aba DISPONIBILIDADE GERAL` (status 400); `recusa data ausente ou inválida` (status 400); `recusa buffer que não é planilha` (status 400).
- [ ] **Step 2:** Run `node --test tests/estoqueDisponivel.test.ts` — Expected: FAIL (módulo não existe).
- [ ] **Step 3: Implement** `lerPlanilhaEstoque` em `server/estoqueDisponivel.js`. Casar nomes de aba e de coluna ignorando acento, caixa e espaços extras (o `.xlsb` real traz `Estoque Chão (Kg)`); cabeçalho = primeira linha cuja primeira célula começa com "produto c"; itens vão até "Total Geral" ou código vazio; código sempre texto sem `.0`.
- [ ] **Step 4:** Run the same command — Expected: PASS.
- [ ] **Step 5:** Commit `feat: leitor da planilha de disponibilidade`.

### Task 2: Armazenamento

**Files:**
- Create: `server/estoqueBanco.js`
- Test: `tests/estoqueBanco.test.ts`

**Interfaces:**
- Consumes: `ItemEstoque` da Task 1; `gravar()` de `server/emissorBanco.js` (banco aberto para escrita) como em `server/vendasJbs.js`.
- Produces: `salvarEstoque(db, planilha: { data, unidade, itens }, recebidoEm: string): { salvo: boolean, motivo?: 'mais-antiga' }`; `estoqueAtual(db): { data: string, unidade: string, recebidoEm: string, itens: ItemEstoque[] } | null`; tabela `estoque_disponivel (data, unidade, codigo, descricao, disponibilidade, estoque_pronto, carteira_alocada, reprocesso, producao_prevista, recebido_em)` criada por `prepararEstoque(db)`.

- [ ] **Step 1: Failing tests** (banco em memória/temporário, como `tests/helpers.ts`): `guarda e devolve a planilha mais recente`; `mesma data substitui as linhas (sem duplicar)`; `data mais antiga que a atual não substitui (salvo false, motivo mais-antiga)`; `apaga planilhas com mais de 7 dias da data mais recente`; `estoqueAtual devolve null sem nada`.
- [ ] **Step 2:** Run `node --test tests/estoqueBanco.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** as três funções; a troca de uma data é apagar e inserir numa transação.
- [ ] **Step 4:** Run — Expected: PASS.
- [ ] **Step 5:** Commit `feat: guardar estoque disponível no banco`.

### Task 3: Rotas

**Files:**
- Create: `server/estoqueRoutes.js`
- Modify: `server/index.js` (montar o router do script ao lado de `/api/sincronia`, antes do login; montar o das pessoas junto de `/api/vendas-jbs`, linha ~278)
- Test: `tests/estoqueRoutes.test.ts`

**Interfaces:**
- Consumes: Tasks 1 e 2.
- Produces: `criarRouterEstoqueScript({ token = process.env.FRIBOI_TOKEN_ESTOQUE ?? '' })` com `POST /` (corpo cru até `MAX_ARQUIVO`, cabeçalho `x-token-estoque`) montado em `/api/estoque/planilha`; `router` (login) com `GET /` e `POST /manual`, montado em `/api/estoque`. Resposta do POST: `{ ok: true, data, itens: number, salvo: boolean }`; erros `{ error: string }`.

- [ ] **Step 1: Failing tests** (subir o app como `tests/sincronia*.test.ts`/`helpers.ts`): `sem variável de token a rota do script dá 404`; `token errado dá 401 e não grava`; `token certo grava e GET /api/estoque devolve a data e os itens`; `GET sem planilha devolve { vazio: true }`; `POST /manual com login grava`; `POST /manual sem login é recusado`; `planilha inválida dá 400 e mantém a anterior`; `reenvio da mesma planilha não duplica`.
- [ ] **Step 2:** Run `node --test tests/estoqueRoutes.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** os dois routers; erros inesperados viram 500 com mensagem genérica e `console.error` com o contexto (padrão `falhar` de `server/vendasJbsRoutes.js`). Montagem em `server/index.js`.
- [ ] **Step 4:** Run — Expected: PASS.
- [ ] **Step 5:** Commit `feat: rotas do estoque disponível`.

### Task 4: Script do Gmail

**Files:**
- Create: `scripts/apps-script/estoque-gmail.gs`, `docs/estoque-gmail.md`
- Test: `tests/estoqueGmail.test.ts` (mesma técnica de `tests/instrucoesGmail.test.ts`: Gmail/UrlFetch falsos, código rodando no `vm`)

**Interfaces:**
- Produces: função `enviarEstoque()` (gatilho de 10 min) com `CONFIG = { URL: '', TOKEN: '', REMETENTE: 'liberato@friboi.com.br', DIAS: 3 }`.

- [ ] **Step 1: Failing tests**: `envia o anexo Disponibilidade Congelado*.xlsb do remetente com o token e marca a conversa`; `não marca a conversa quando o sistema responde erro (tenta de novo no próximo ciclo)`; `ignora anexo de outro nome ou de outro remetente`; `não reenvia conversa já marcada`; `sem URL ou TOKEN no CONFIG não faz nada`.
- [ ] **Step 2:** Run `node --test tests/estoqueGmail.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** o `.gs` seguindo `instrucoes-gmail.gs` (rótulo `HAJAN/estoque-enviado`, só lê). Escrever `docs/estoque-gmail.md` com a instalação passo a passo para leigo (criar script, preencher CONFIG, gatilho, rodar uma vez e autorizar) e o ajuste da variável no Railway.
- [ ] **Step 4:** Run — Expected: PASS.
- [ ] **Step 5:** Commit `feat: script do Gmail que envia o estoque`.

### Task 5: Tela de Vendas

**Files:**
- Create: `src/vendas/estoque.ts` (função pura), `src/vendas/EstoqueDisponivel.tsx`
- Modify: `src/api.ts` (junto de `vendasJbs`, linha ~545), `src/types.ts`, `src/screens/VendasJbsScreen.tsx` (bloco no topo da lista, abaixo de `vendas-topo`), `src/vendas.css`
- Test: `tests/estoqueTela.test.ts`

**Interfaces:**
- Consumes: `GET /api/estoque`, `POST /api/estoque/manual` (Task 3).
- Produces: `textoParaCliente(estoque: { data: string, itens: ItemEstoque[] }): string` (primeira linha `Disponível em DD/MM/AAAA`, depois uma linha `Produto: N kg` por item com disponibilidade > 0, número no formato brasileiro); `filtrarEstoque(itens, busca: string): ItemEstoque[]` (sem acento, por código ou descrição); `api.estoque()` e `api.estoqueEnviar(arquivo: File)`.

- [ ] **Step 1: Failing tests** para `textoParaCliente` (ignora zero/negativo, formato `1.234,5 kg`, nome com vírgula e aspas intacto) e `filtrarEstoque` (sem acento, por código).
- [ ] **Step 2:** Run `node --test tests/estoqueTela.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** as duas funções e o componente: bloco recolhível "Disponível hoje" com data, aviso destacado quando a data não é hoje (`todayISO` de `src/utils.ts`), busca, tabela (Produto, Disponibilidade, Estoque Pronto, Carteira Alocada), "Copiar lista" (`navigator.clipboard`, com aviso de copiado) e "Enviar planilha" (input de arquivo `.xlsb`). Sem planilha: texto "Nenhuma planilha de estoque recebida ainda".
- [ ] **Step 4:** Run `node --test tests/*.test.ts` e `npm run build` — Expected: PASS, sem erro de tipo.
- [ ] **Step 5:** Commit `feat: estoque disponível na guia Vendas`.

### Task 6: Registro de atividade e fechamento

**Files:**
- Modify: `server/registroRoutes.js` (e onde o registro classifica quem fez a ação; ler o arquivo antes — existe só depois de partir de `origin/acompanhamento`), `docs/estoque-gmail.md`, `ATUALIZACOES.md`
- Test: `tests/registro*.test.ts` existente (acrescentar casos)

**Interfaces:**
- Consumes: classificação de autor do registro (PR #78) e as rotas da Task 3.

- [ ] **Step 1: Failing tests**: envio com token certo aparece como `estoque (script do Gmail)`; token errado como `estoque (token inválido)`; o corpo do arquivo nunca é gravado.
- [ ] **Step 2:** Run `node --test tests/registro*.test.ts` — Expected: FAIL nos novos casos.
- [ ] **Step 3: Implement** a classificação do autor para `/api/estoque/planilha` no mesmo padrão da sincronia.
- [ ] **Step 4:** Run `node --test tests/*.test.ts` e `npm run build` — Expected: tudo PASS.
- [ ] **Step 5:** Commit `feat: estoque no registro de atividade`; abrir PR para `acompanhamento`; depois do merge, quem tem acesso ao Railway cria `FRIBOI_TOKEN_ESTOQUE` (32+ caracteres) e instala o script conforme `docs/estoque-gmail.md`; conferir na tela de Vendas com a planilha de 09-12 e no Registro.

---

## Self-review

- Cobertura da spec: leitura da aba (T1), tabela + 7 dias + não substituir por antiga (T2), rotas script/manual/consulta + token 404/401 (T3), Apps Script com rótulo, só leitura (T4), bloco na tela com data/aviso/busca/copiar/manual (T5), registro de atividade (T6), token separado e docs (T3/T4/T6).
- Tipos consistentes: `ItemEstoque` e `lerPlanilhaEstoque` definidos na T1 e usados igual nas T2, T3 e T5; `salvarEstoque`/`estoqueAtual` na T2 e nas rotas da T3.
- Review Focus: cada linha tem teste na tarefa dona (aba/arquivo/data inválidos T1 e T3; antiga e reenvio T2 e T3; token T3 e T6; copiar T5; aviso de data T5).
