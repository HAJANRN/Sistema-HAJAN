# Montar mensagem de estoque (WhatsApp) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Na guia Vendas, montar uma mensagem de WhatsApp com vários produtos, as unidades que os têm disponíveis e um preço por produto.

**Architecture:** Uma rota nova devolve, para a planilha mais recente, os produtos com as unidades de disponibilidade > 0 (data e tipo escolhidos); o navegador cuida da busca, da seleção e do texto (função pura). O painel é uma segunda aba do bloco de estoque, em duas colunas (montar | mensagem ao vivo).

**Tech Stack:** Node (`node:sqlite`, express), React/TypeScript, CSS de `src/vendas.css`, `node --test tests/*.test.ts`.

**Spec:** `docs/superpowers/specs/2026-12-09-mensagem-whatsapp-design.md` (inclui a tabela de preços da semana)

## Global Constraints

- Branch novo a partir de `origin/acompanhamento` no clone `C:\Users\Trabalho\HAJAN-git\Sistema-HAJAN`; git é `%LOCALAPPDATA%\Programs\MinGit\cmd\git.exe`; sem biblioteca nova.
- A mensagem não leva quantidade; um preço por produto (R$/kg, formato brasileiro `24,90`), vindo da tabela da semana (Preço Comercial) e editável; o Preço Régua nunca vai na mensagem; preço em branco: o produto entra sem a linha de preço e a tela avisa.
- Tabela de preços: mesmo token `FRIBOI_TOKEN_ESTOQUE`, rota `POST /api/estoque/precos` (cabeçalho `x-token-estoque`, 404 sem a variável), limite 40 MB; só a tabela mais recente é guardada; ler só a aba `NE`; script do Gmail novo e separado, com `CONFIG_PRECOS`.
- Só unidades com `disponibilidade > 0` para a data e o tipo escolhidos.
- Negrito do WhatsApp com `*texto*`; cabeçalho `*Disponível para você — DD/MM*`; linha de unidades `• AFT · CPG`; linha de preço `• R$ 24,90/kg`; produtos separados por linha em branco.
- Título do painel da direita: **Mensagem** (não "Mensagem para o cliente"); botão **Copiar para WhatsApp**.
- Nada guardado entre visitas. Acessível por teclado, campos com rótulo, responsivo (2 colunas no desktop, 1 no celular).
- Visual moderno com os tokens de `src/vendas.css`; aplicar as orientações do skill `frontend-design:frontend-design` na Tarefa 3.

## Review Focus

- Tabela de preços inválida (sem a aba, sem a linha de títulos, preços não numéricos): erro 400 e a tabela anterior continua valendo.
- Código do estoque que não existe na tabela: aparece sem preço (o vendedor digita), nunca com preço de outro produto.
- Preço Régua nunca aparece no texto da mensagem.
- Tabela vencida (vigência anterior a hoje): aviso visível, sem bloquear.

- Produto sem nenhuma unidade com estoque não pode ser oferecido (não aparece na busca/seleção).
- Preço digitado com vírgula, ponto, vazio ou valor inválido (`abc`, negativo, zero): vazio/zero/negativo/texto viram "sem preço"; `24.9` e `24,9` viram `24,90`.
- Nome de produto com aspas, `*` ou `_` não quebra o negrito do WhatsApp.
- Mudar data ou tipo depois de escolher produtos: unidades que deixaram de ter estoque saem da seleção e o produto sem unidades some da mensagem.
- Mensagem sem nenhum produto: botão de copiar desabilitado, sem texto vazio enviado.
- Falha ao copiar (clipboard bloqueado): aviso em tela, não erro mudo.

---

### Task 0: Tabela de preços da semana (leitor, banco, rota)

**Files:**
- Create: `server/precosSemana.js`
- Modify: `server/estoqueBanco.js` (tabela `preco_semana`), `server/estoqueRoutes.js` (rota do script e envio manual), `server/index.js` (montar `/api/estoque/precos` antes do login), `server/registroRoutes.js` (autor "estoque (script do Gmail)" também para `/api/estoque/precos`)
- Test: `tests/precosSemana.test.ts`, `tests/estoqueRoutes.test.ts`, `tests/registro.test.ts`

**Interfaces:**
- Produces: `lerTabelaPrecos(arquivo: Buffer): { vigencia: string, validaAte: string | null /* AAAA-MM-DD */, itens: { codigo: string, comercial: number, regua: number | null }[] }` (erro com `status = 400`; `validaAte` deduzido de `Vigencia: 03 a 07/11` usando a data atual para o ano); `salvarPrecos(db, tabela, recebidoEm): void` (substitui tudo); `precosAtuais(db): { vigencia, validaAte, recebidoEm, porCodigo: Record<string, { comercial: number, regua: number | null }> } | null`; `POST /api/estoque/precos` (script, token) e `POST /api/estoque/precos/manual` (login), respondendo `{ ok: true, itens: number, vigencia: string }`.

- [ ] **Step 1: Failing tests** — leitor: `lê vigência, códigos e preços da aba NE`, `deduz validaAte da vigência`, `recusa arquivo sem a aba NE`, `recusa sem linha de títulos`, `ignora linha sem código numérico`; banco: `substitui a tabela anterior`, `precosAtuais null sem tabela`; rotas: `token certo grava`, `token errado 401 e sem variável 404`, `tabela inválida mantém a anterior`; registro: `envio da tabela aparece como estoque (script do Gmail)`.
- [ ] **Step 2:** Run `node --test tests/precosSemana.test.ts tests/estoqueRoutes.test.ts tests/registro.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** o leitor (ler só a aba `NE`, limite de linhas como em `server/estoqueDisponivel.js`), a tabela e as rotas, reaproveitando `tokenConfere`/`corpoCru` de `server/estoqueRoutes.js`.
- [ ] **Step 4:** Run the same command — Expected: PASS.
- [ ] **Step 5:** Commit `feat: tabela de preços da semana`.

### Task 1: Rota e consulta de produtos disponíveis

**Files:**
- Modify: `server/estoqueBanco.js`, `server/estoqueRoutes.js`
- Test: `tests/estoqueBanco.test.ts`, `tests/estoqueRoutes.test.ts`

**Interfaces:**
- Consumes: tabela `estoque_linhas` (`planilha, data, unidade, temperatura, codigo, descricao, disponibilidade`).
- Consumes: `precosAtuais` (Task 0).
- Produces: `produtosDisponiveis(db, filtros?: { data?: string, temperatura?: string }): { planilha: string, data: string, temperatura: string, vigencia: string | null, validaAte: string | null, produtos: { codigo: string, descricao: string, unidades: string[], preco: number | null, regua: number | null }[] } | null` (data/temperatura inválidas voltam ao padrão, como `estoqueAtual`; produtos ordenados por descrição, unidades em ordem alfabética, só `disponibilidade > 0`); rota `GET /api/estoque/disponivel?data=&temperatura=` (login) respondendo esse objeto ou `{ vazio: true }`.

- [ ] **Step 1: Failing tests** — banco: `produtosDisponiveis devolve produto com todas as unidades que têm estoque`, `ignora unidade com disponibilidade zero ou negativa`, `junta preço comercial e régua pelo código e deixa null quando o código não está na tabela`, `produto sem nenhuma unidade com estoque não aparece`, `filtro inválido volta ao padrão`, `null sem planilha`. Rota: `GET /disponivel devolve produtos com unidades` e `GET /disponivel sem planilha devolve { vazio: true }`.
- [ ] **Step 2:** Run `node --test tests/estoqueBanco.test.ts tests/estoqueRoutes.test.ts` — Expected: FAIL (função/rota inexistentes).
- [ ] **Step 3: Implement** `produtosDisponiveis` em `server/estoqueBanco.js` reaproveitando a escolha de padrão de `estoqueAtual` (extrair a função de escolha, sem duplicar) e a rota em `server/estoqueRoutes.js` (declarar `/disponivel` antes de qualquer rota com parâmetro).
- [ ] **Step 4:** Run the same command — Expected: PASS.
- [ ] **Step 5:** Commit `feat: consulta de produtos disponíveis por unidade`.

### Task 2: Texto da mensagem (função pura)

**Files:**
- Create: `src/vendas/mensagem.ts`
- Test: `tests/estoqueMensagem.test.ts`

**Interfaces:**
- Produces: `interface ItemMensagem { codigo: string; descricao: string; unidades: string[]; preco: string /* texto; vem preenchido com o preço comercial */ }` (`preco` é o texto digitado); `normalizarPreco(texto: string): number | null` (aceita `24,9`, `24.9`, `1.234,50`; vazio, zero, negativo ou inválido → `null`); `montarMensagem(itens: ItemMensagem[], dataIso: string): string` (itens sem unidades são ignorados; retorna `''` se não sobrar nenhum); `escaparWhatsApp(texto: string): string` (remove `*` e `_` que quebrariam o negrito).

- [ ] **Step 1: Failing tests** — exatamente: `monta o cabeçalho, produtos, unidades e preço no formato combinado` (esperado `'*Disponível para você — 10/12*\n\n*COSTELA DO TRASEIRO BOV CONG*\n• AFT · CPG\n• R$ 24,90/kg\n\n*RABO BOV CONG*\n• AFT\n• R$ 31,50/kg'`), `preço em branco omite a linha de preço`, `normalizarPreco: 24,9 e 24.9 viram 24.9; 1.234,50 vira 1234.5; abc, 0, -3 e vazio viram null`, `nome com asterisco ou sublinhado não quebra o negrito`, `produto sem unidades fica fora e sem itens devolve texto vazio`.
- [ ] **Step 2:** Run `node --test tests/estoqueMensagem.test.ts` — Expected: FAIL (módulo inexistente).
- [ ] **Step 3: Implement** as três funções em `src/vendas/mensagem.ts`; reaproveitar `dataBr` de `src/vendas/estoque.ts` (só dia/mês no cabeçalho) e formatar o preço com `toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })`.
- [ ] **Step 4:** Run the same command — Expected: PASS.
- [ ] **Step 5:** Commit `feat: texto da mensagem de estoque para WhatsApp`.

### Task 3: Painel "Montar mensagem"

**Files:**
- Create: `src/screens/vendas/MontarMensagem.tsx`
- Modify: `src/api.ts` (junto de `estoque`; `estoquePrecosEnviar(arquivo)`), `src/vendas/estoque.ts` (tipo `ProdutoDisponivel`), `src/screens/vendas/EstoqueDisponivel.tsx` (abas "Consultar" | "Montar mensagem"), `src/vendas.css`
- Test: `tests/estoqueMensagem.test.ts` (regra de seleção abaixo)

**Interfaces:**
- Consumes: `GET /api/estoque/disponivel` (Task 1); `montarMensagem`, `normalizarPreco`, `ItemMensagem` (Task 2); `filtro` (data, tipo) do bloco de estoque.
- Produces: `api.estoqueDisponivel(filtro?: { data?: string; temperatura?: string })`; `interface ProdutoDisponivel { codigo: string; descricao: string; unidades: string[]; preco: number | null; regua: number | null }`; função pura `podarSelecao(itens: ItemMensagem[], produtos: ProdutoDisponivel[]): ItemMensagem[]` em `src/vendas/mensagem.ts` (remove unidades que deixaram de existir e produtos que ficaram sem unidade) e `<MontarMensagem data={string} temperatura={string} />`.

- [ ] **Step 1: Failing test** `podarSelecao tira unidades sem estoque e produtos sem unidades` (cobre a mudança de data/tipo).
- [ ] **Step 2:** Run `node --test tests/estoqueMensagem.test.ts` — Expected: FAIL (função inexistente).
- [ ] **Step 3: Implement** `podarSelecao`; `api.estoqueDisponivel`; o componente em duas colunas (esquerda: 1 · Produto com busca por nome/código ignorando acento via `filtrarEstoque`-like, 2 · Unidades como chips alternáveis com atalho "todas", 3 · Preço com prefixo `R$` e sufixo `/kg`, já preenchido com o Preço Comercial e com a dica "mín. X" (régua), aviso de tabela vencida (vigência) e botão "Enviar tabela" (manual), botão "+ adicionar outro produto" e lista dos produtos já adicionados com remover; direita: painel **Mensagem** com a prévia em balão verde, botão **Copiar para WhatsApp** desabilitado sem itens, aviso de produtos sem preço e confirmação "Copiada!" que some sozinha; falha do clipboard mostra aviso). Ao mudar data/tipo recarregar produtos e aplicar `podarSelecao`. Estilo: chips arredondados, estados de foco visíveis, `@media (max-width: 760px)` para uma coluna com a Mensagem embaixo.
- [ ] **Step 4:** Run `node --test tests/*.test.ts` e `npm run build` — Expected: testes de estoque passam (7 falhas conhecidas só por falta de `data/hajan.db`), build sem erro de tipo.
- [ ] **Step 5:** Commit `feat: painel para montar mensagem de estoque no WhatsApp`; abrir o PR (link do GitHub) e conferir a tela no navegador com a planilha real.

---

## Self-review

(Ordem de execução: Tarefa 0, 1, 2, 3, 4.)

- Cobertura da spec: rota de produtos com unidades (T1), cabeçalho/produtos/unidades/preço/escape e preço em branco (T2), painel em duas colunas, abas, "todas", copiar com confirmação e aviso de falha, poda ao mudar data/tipo, título "Mensagem", responsivo (T3).
- Tipos consistentes: `ItemMensagem`, `montarMensagem`, `normalizarPreco` definidos na T2 e usados igual na T3; `ProdutoDisponivel` casa com o retorno de `produtosDisponiveis` (T1).
- Review Focus: produto sem estoque (T1), preço inválido e escape (T2), poda e mensagem vazia (T3).

### Task 4: Script do Gmail para a tabela de preços

**Files:**
- Create: `scripts/apps-script/precos-gmail.gs`
- Modify: `docs/estoque-gmail.md` (seção "Tabela de preços")
- Test: `tests/precosGmail.test.ts` (mesma técnica de `tests/estoqueGmail.test.ts`)

**Interfaces:**
- Produces: `enviarPrecos()` e `instalarPrecos()` / `desinstalarPrecos()` com `CONFIG_PRECOS = { URL: '', TOKEN: '', REMETENTE: '', DIAS: 10 }`, rótulo `HAJAN/precos-enviado`; nomes diferentes dos do script do estoque para os dois arquivos poderem morar no mesmo projeto do Apps Script.

- [ ] **Step 1: Failing tests**: `envia o anexo TABELA*.xlsx do remetente com o token e marca a conversa`, `não marca quando o sistema responde erro`, `ignora anexo de outro nome ou remetente`, `com vários e-mails novos envia só o mais recente`, `sem URL, TOKEN ou REMETENTE no CONFIG_PRECOS não faz nada`.
- [ ] **Step 2:** Run `node --test tests/precosGmail.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** o `.gs` seguindo `scripts/apps-script/estoque-gmail.gs` (só lê; não apaga nem responde) e documentar a instalação.
- [ ] **Step 4:** Run `node --test tests/*.test.ts` e `npm run build` — Expected: PASS (7 falhas conhecidas por falta de `data/hajan.db`), build sem erro.
- [ ] **Step 5:** Commit `feat: script do Gmail para a tabela de preços`; abrir o PR; depois do merge e do deploy, o usuário cola o arquivo novo no Apps Script, preenche `CONFIG_PRECOS` e roda `instalarPrecos`.
