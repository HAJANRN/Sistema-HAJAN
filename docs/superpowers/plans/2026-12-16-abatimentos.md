# Abatimentos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Aba "Abatimentos" em Anomalias: lê três planilhas da JBS, mostra o que está parado e monta o pedido (e-mail e formulário).

**Architecture:** O servidor lê as planilhas, guarda só as linhas da HAJAN em SQLite e calcula a situação dos pedidos. A tela escolhe APs e boleto, monta o e-mail e pede o formulário pronto ao servidor. Nada é enviado sozinho.

**Tech Stack:** React 19 + TS, Express 5, node:sqlite, `xlsx` (ler), `fflate` (gravar o formulário), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-16-abatimentos-design.md`. Desenho do formulário: `docs/superpowers/plans/anexos/exemplo-formulario-abatimento.mjs` (amostra aprovada).

## Global Constraints

- Repositório público: testes com dados fictícios; nunca copiar as planilhas reais para o repositório; nenhum endereço de e-mail no código.
- Representante: código `1677169`. Linha de outro representante é descartada antes do banco.
- Dinheiro em centavos inteiros; datas em `AAAA-MM-DD`; serial do Excel convertido em UTC (base 1899-12-30).
- Arquivos novos; `src/api.ts` e outros com mais de 800 linhas recebem só o mínimo.
- Textos em português; objetos novos em vez de mutação.
- Commit só com o OK da pessoa usuária; um pull request por dia, para `acompanhamento`.

## Review Focus

1. Planilha no lugar errado (AP no campo de posição) → 400 claro, nada gravado. (Task 1)
2. Planilha sem nenhuma linha da HAJAN → 400, os dados anteriores ficam. (Tasks 1, 4)
3. AP ou título já em pedido aberto → 409; cancelar libera. (Task 2)
4. Posição antiga ou igual à anterior → pedido não vira "entrou". (Task 2)
5. Nenhum boleto comporta o total → não sugerir título e dizer o motivo. (Task 5)

---

### Task 1: Leitor das planilhas

**Files:** Create `server/abatimentosPlanilhas.js`, `tests/fixturaAbatimento.ts`, `tests/abatimentosPlanilhas.test.ts`.

**Interfaces — Produces:** `lerPlanilha(buffer: Buffer, tipo: 'ap'|'titulos'|'ra'): { linhas: object[], descartadas: number }`; erros com `status: 400`. Linhas:
- ap: `{ titulo, loja, lojaNome, grupo, grupoNome, saldo, assinada, nfd, ocorrencia, lancamento }`
- titulos: `{ titulo, loja, lojaNome, grupo, grupoNome, nf, vencimento, parcela, quitado, saldo, tipoCobranca, boleto }`
- ra: `{ nfd, nfOrigem, cliente, valor, situacao, dias, ra }`

Formato: AP e posição são a aba `Sheet` com **duas** linhas de cabeçalho (grupo na 1ª, só na primeira coluna do grupo; nome na 2ª, repetido entre grupos). A chave é `grupo/nome`, copiando o grupo para a direita. Ler com `raw: true`. Linha de dado: título casa com `^\d{8,}-\d+` (ignora totais). RA é a aba `DADOS`, um cabeçalho.

Chaves usadas (AP e posição): `Dados Título/Título`, `Dados Título/Data Vencimento`, `Dados Título/Data Lançamento`, `Terceiro/Código`, `Terceiro/Nome`, `Terceiro Centralizador/Código`, `Terceiro Centralizador/Nome`, `Tipo Pagamento/Nome`, `Tipo Pagamento/Assinado`, `Representante/Código`, `Valores/Saldo`. Só AP: `Ocorrência/Ocorrência (RACC)` (de onde saem `Ocor.:n` e `NFD: n`). Só posição: `Dados Título/Documento` (tirar zeros à esquerda), `Valores/Parcela`, `Valores/Quitado`.
RA: `Representante` (código entre parênteses), `Terceiro Nome`, `NFD Numero`, `NF Origem Numero`, `NPrinting2 - Devolucao Valor (R$)`, `Devolução Status`, `Dias em Aberto`, `RA Codigo` (`-` vira `''`).
`assinada` = Assinado começa com `2`. `boleto` = Tipo Pagamento é `COB-BOLETO BANCÁRIO`. AP se reconhece por Tipo Pagamento `PAG-…`; posição por `COB-…` ou `CESSÃO…`.

- [ ] **Step 1: fixtures e testes que falham.** `fixturaAbatimento.ts` exporta `planilhaAp(linhas)`, `planilhaTitulos(linhas)`, `planilhaRa(linhas)` → `Buffer`, com `XLSX.utils.aoa_to_sheet`, duas linhas de cabeçalho, `Valores/Saldo` **e** `Valores (Indexado)/Saldo` (este 0), uma linha de total e uma de outro representante.

```ts
test('AP: lê pelo grupo e nome, em centavos, e descarta outro representante', () => {
  const { linhas, descartadas } = lerPlanilha(planilhaAp([
    { titulo: '0100000001-001', saldo: 100.00, assinado: '2-ASSINADO', ocorrencia: 'Ocor.:1000001 | Data: 01/12/2026 | R$ 100,00 | NFD: 11111' },
    { titulo: '0100000009-001', representante: 999 },
  ]), 'ap');
  assert.equal(linhas.length, 1); assert.equal(descartadas, 1);
  assert.deepEqual([linhas[0].saldo, linhas[0].assinada, linhas[0].nfd, linhas[0].ocorrencia], [10000, true, '11111', '1000001']);
});
test('posição: nota sem zeros à esquerda, data do serial e boleto marcado', () => {
  const [t] = lerPlanilha(planilhaTitulos([{ documento: '012345', vencimento: '2026-12-22', parcela: 5000, quitado: 0, saldo: 5000 }]), 'titulos').linhas;
  assert.deepEqual([t.nf, t.vencimento, t.saldo, t.boleto], ['12345', '2026-12-22', 500000, true]);
});
test('planilha no lugar errado é recusada', () => {
  assert.throws(() => lerPlanilha(planilhaAp([{}]), 'titulos'), { status: 400, message: /APs/ });
});
test('sem linha da HAJAN é recusada', () => {
  assert.throws(() => lerPlanilha(planilhaAp([{ representante: 999 }]), 'ap'), { status: 400, message: /1677169/ });
});
test('coluna que falta é nomeada', () => {
  assert.throws(() => lerPlanilha(planilhaAp([{}], { sem: 'Valores/Saldo' }), 'ap'), { status: 400, message: /Valores\/Saldo/ });
});
```
Mais um para `ra`: linha da HAJAN com `RA Codigo: '-'` sai com `ra: ''` e `valor` em centavos.

- [ ] **Step 2:** `node --test tests/abatimentosPlanilhas.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** implementar `lerPlanilha`.
- [ ] **Step 4:** mesmo comando → PASS.
- [ ] **Step 5: conferência fora do repositório** com os três arquivos reais, comparando as contagens com as planilhas.
- [ ] **Step 6: Commit** `feat: ler as planilhas de abatimento`

### Task 2: Banco, painel e situação dos pedidos

**Files:** Create `server/abatimentos.js`, `tests/abatimentos.test.ts`.

**Interfaces — Consumes:** linhas da Task 1. **Produces:**
- `prepararAbatimentos(db): db` (tabelas `abat_importacoes`, `abat_ap`, `abat_titulos`, `abat_ra`, `abat_pedidos`)
- `guardar(db, tipo, linhas, agora = new Date())` — substitui o tipo numa transação; em `titulos`, recalcula os pedidos
- `painel(db, hoje): { importadas: {ap,titulos,ra}, grupos: Grupo[], devolucoes: RaLinha[], pedidos: Pedido[] }`
- `Grupo = { grupo, nome, aps: (Ap & { livre })[], titulos: (Titulo & { cnpj, livre })[], disponivel, semAssinatura }` — `titulos` só boleto com `vencimento >= hoje`; `disponivel` = APs livres e assinadas
- `criarPedido(db, { titulo, aps: string[] }, por, agora): Pedido`
- `marcarEntrou(db, id)`, `cancelarPedido(db, id)`
- `dadosDoPedido(db, { titulo, aps }): { cliente: {nome, cnpj, codigo}, titulo, aps, total }` (valida; usado por `criarPedido` e pelo formulário). Se já existe pedido não cancelado com o mesmo título e as mesmas APs, devolve os dados guardados nele, sem validar de novo
- `Pedido = { id, titulo, nf, vencimento, grupoNome, cliente: {nome, codigo}, aps: [{titulo, valor, nfd, ocorrencia, lancamento}], total, situacao: 'pedido'|'entrou'|'conferir'|'cancelado', quitadoBase, saldoBase, posicaoEm, criadoEm, por }`

Regras: CNPJ = `cad_clientes_lojas.cnpj` pelo `codigo` da loja do título (`''` se não achar). Validar: título é boleto a vencer; APs existem, assinadas, do mesmo grupo; `total < saldo` (400). AP ou título em pedido não cancelado → 409. Situação (só para quem não é `entrou`/`cancelado`), ao guardar posição com `importadaEm > posicaoEm`: título ausente → `conferir`; `quitado - quitadoBase >= total` → `entrou`; senão `pedido`. `entrou` não volta. AP de pedido não cancelado nunca fica `livre`; título fica ocupado só enquanto `pedido`/`conferir`.

- [ ] **Step 1: testes que falham** (banco `new DatabaseSync(':memory:')`, mais `prepararCadastros(db)`):

```ts
test('entra quando o quitado sobe pelo menos o total', () => {
  const db = comDados(); // título saldo 500000, quitado 0; APs 10000 e 20000
  const p = criarPedido(db, { titulo: T, aps: [A, B] }, 'ana', dia1);
  assert.equal(p.total, 30000);
  guardar(db, 'titulos', [{ ...titulo, quitado: 30000, saldo: 470000 }], dia2);
  assert.equal(painel(db, hoje).pedidos[0].situacao, 'entrou');
  guardar(db, 'titulos', [outroTitulo], dia3);
  assert.equal(painel(db, hoje).pedidos[0].situacao, 'entrou');
});
test('posição igual ou antiga não marca como entrou', () => {
  const db = comDados(); criarPedido(db, { titulo: T, aps: [A] }, 'ana', dia2);
  guardar(db, 'titulos', [titulo], dia3);
  assert.equal(painel(db, hoje).pedidos[0].situacao, 'pedido');
  guardar(db, 'titulos', [{ ...titulo, quitado: 99999 }], dia1);
  assert.equal(painel(db, hoje).pedidos[0].situacao, 'pedido');
});
test('AP e título não entram em dois pedidos; cancelar libera', () => {
  const db = comDados(); const p = criarPedido(db, { titulo: T, aps: [A] }, 'ana', dia1);
  assert.throws(() => criarPedido(db, { titulo: T2, aps: [A] }, 'ana', dia1), { status: 409 });
  assert.throws(() => criarPedido(db, { titulo: T, aps: [B] }, 'ana', dia1), { status: 409 });
  cancelarPedido(db, p.id);
  assert.equal(criarPedido(db, { titulo: T, aps: [A] }, 'ana', dia1).situacao, 'pedido');
});
```
Mais: AP sem assinatura → 400; AP de outro grupo → 400; título vencido → 400; `total >= saldo` → 400; título sumido → `conferir`; CNPJ vem do cadastro e é `''` quando não há loja.

- [ ] **Step 2:** `node --test tests/abatimentos.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Commit** `feat: guardar as planilhas e acompanhar os pedidos de abatimento`

### Task 3: Formulário em Excel

**Files:** Create `server/formularioAbatimento.js` (portar o desenho da amostra em `docs/superpowers/plans/anexos/`), `tests/formularioAbatimento.test.ts`.

**Interfaces — Produces:**
- `montarFormulario({ solicitadoEm, cliente: {nome, cnpj, codigo}, titulo: {titulo, nf, vencimento, saldo}, aps: [{titulo, nfd, ocorrencia, lancamento, valor}], solicitante }): Uint8Array`
- `nomeDoFormulario(dados): string` → `Formulario Abatimento NF JBS 12345 Vcto 22dez2026 CLIENTE.xlsx` (sem `\ / : * ? " < > |`)

Ao menos 5 linhas de AP; com mais, a tabela cresce. Total e novo valor são fórmulas com o valor já calculado. Área de impressão cobre até "Solicitante".

- [ ] **Step 1: testes que falham:** abrir com `XLSX.read` e conferir: razão social, nota e vencimento presentes; com 2 APs a fórmula do total é `SUM(F15:F19)` e o novo valor `4700`; com 8 APs as 8 aparecem e a fórmula é `SUM(F15:F22)`; texto com `<&>` volta igual; `nomeDoFormulario` com cliente `A/B` não contém `/`.
- [ ] **Step 2:** `node --test tests/formularioAbatimento.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: conferir o visual:** gerar com dados fictícios, exportar PDF pelo Excel e comparar com a amostra.
- [ ] **Step 6: Commit** `feat: gerar o formulário de abatimento`

### Task 4: Rotas

**Files:** Create `server/abatimentosRoutes.js`, `tests/abatimentosRoutes.test.ts`; Modify `server/index.js` (montar **antes** de `app.use('/api/anomalias', …)`, senão `/:id` captura `abatimentos`).

**Interfaces — Consumes:** Tasks 1–3. **Produces** (sob `/api/anomalias/abatimentos`):
- `GET /` → `painel`
- `PUT /planilha/:tipo` (`express.raw`, `20mb`) → `{ total, descartadas }`; tipo desconhecido 404
- `POST /pedidos` `{titulo, aps}` → 201 `Pedido` (`por` = `quemFez`, como em `prorrogacoesRoutes.js`)
- `POST /pedidos/:id/entrou`, `POST /pedidos/:id/cancelar`
- `POST /formulario` `{titulo, aps, cnpj, solicitante}` → xlsx; os valores saem do banco (`dadosDoPedido`), do cliente só `cnpj` e `solicitante`. Depois de registrado o pedido, o formulário continua disponível (ver `dadosDoPedido`).

Erros 400/404/409 devolvem `{ error }`; outros, 500 genérico. Sem mudança em `equipes.js`: `/anomalias` já é área comum.

- [ ] **Step 1: testes que falham** (app Express como em `tests/formularioProrrogacao.test.ts`): enviar a fixture de AP → 200 `{total:1}`; enviar planilha sem HAJAN → 400 e `GET /` continua com a anterior; pedido repetido → 409; formulário responde `spreadsheetml`; `podeAcessarApi('vendas','PUT','/anomalias/abatimentos/planilha/ap') === true`.
- [ ] **Step 2:** `node --test tests/abatimentosRoutes.test.ts` → FAIL.
- [ ] **Step 3:** implementar e montar.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Commit** `feat: rotas dos abatimentos`

### Task 5: Sugestão e e-mail

**Files:** Create `src/abatimentos/tipos.ts` (`Ap`, `Titulo`, `Grupo`, `Pedido`, `Painel`, como na Task 2), `src/abatimentos/regras.ts`, `src/abatimentos/email.ts`, `tests/abatimentosEmail.test.ts`.

**Interfaces — Produces:**
- `sugerir(grupo: Grupo): { aps: string[], titulo: string | null, motivo: string }` — todas as APs livres e assinadas; título livre de vencimento mais próximo com `saldo > total`
- `montarEmail({ cliente: {nome, cnpj}, nf, vencimento, saldo, abatimento, solicitadoEm, hora, assinatura }): { assunto, corpo }`
- `htmlDoEmail(mesmos dados): string`

Texto fixo:
```
Assunto: Abatimento NF JBS {nf} Vcto {dd/mm/aaaa} ({cliente} – Solicitação {dd/mm/aaaa})

Prezados (as),

{Bom dia|Boa tarde}! Favor conceder abatimento (Vide Anexo Formulário):

• {cliente} - {cnpj}

NF JBS {nf} Vcto {dd/mm/aaaa}    R$ {saldo}
Abatimento {dd/mm/aaaa}    R$ {abatimento} -
R$ {saldo - abatimento}

Favor verificar, aguardamos retorno.

Atenciosamente,
{assinatura}
```
HTML: cliente em negrito num marcador; as três linhas de valores numa tabela **sem bordas**, valores à direita, traço sob o abatimento. Escapar todo texto.

- [ ] **Step 1: testes que falham:**

```ts
test('sugere o boleto que vence primeiro e comporta o total', () => {
  const s = sugerir(grupo({ titulos: [boleto('X', '2026-12-18', 100), boleto('Y', '2026-12-22', 500000)] }));
  assert.equal(s.titulo, 'Y'); assert.deepEqual(s.aps, [A, B]);
});
test('sem boleto que comporte, não sugere e diz o motivo', () => {
  const s = sugerir(grupo({ titulos: [boleto('X', '2026-12-18', 100)] }));
  assert.equal(s.titulo, null); assert.match(s.motivo, /300,00/);
});
test('e-mail faz a conta', () => {
  const { assunto, corpo } = montarEmail(dados); // saldo 900000, abatimento 250000
  assert.match(assunto, /^Abatimento NF JBS 123 Vcto 16\/12\/2026 /);
  assert.match(corpo, /R\$ 5\.801,54/);
});
test('nome de cliente não vira tag', () => {
  assert.ok(!htmlDoEmail({ ...dados, cliente: { nome: '<img src=x>', cnpj: '' } }).includes('<img'));
});
```
Sem CNPJ, a linha do cliente sai sem o ` - `.

- [ ] **Step 2:** `node --test tests/abatimentosEmail.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Commit** `feat: sugerir o boleto e montar o e-mail de abatimento`

### Task 6: A aba na tela

**Files:** Create `src/abatimentos/api.ts`, `src/copiarRico.ts`, `src/screens/abatimentos/AbatimentosScreen.tsx`, `src/screens/abatimentos/PedidoAbatimento.tsx`, `src/abatimentos.css`. Modify `src/App.tsx` (terceiro botão "Abatimentos" em `visaoAnomalia`), `src/api.ts` (exportar `request`, `requestPlanilha` e um `baixarPlanilha(path, dados)` tirado de `requestFormulario`), `src/screens/ChamadoProrrogacao.tsx` (usar `copiarRico(texto, html)`).

**Interfaces — Consumes:** Tasks 4 e 5.

Tela, de cima para baixo:
1. Três envios (RA, APs, Posição), cada um com a data do último.
2. Resumo: disponível para abater, sem assinatura, devoluções paradas (por situação).
3. Grupos, maior disponível primeiro; ao abrir: APs com caixa de marcar (loja, NFD, valor; sem assinatura desabilitada com o motivo), boleto escolhido, conta ao vivo.
4. No pedido: CNPJ (preenchido ou para digitar), destinatário, cópia e assinatura guardados no `localStorage`; **Copiar mensagem**, **Abrir no Gmail** (`linkGmail`), **Baixar formulário**. Copiar ou abrir o Gmail registra o pedido; há também "Marcar como pedido".
5. Pedidos, com situação e os botões "Entrou no boleto" e "Cancelar".

Estados: sem planilha, carregando, erro do envio ao lado do campo. Uma coluna no celular. Usar as classes já existentes (`panel`, `btn`, `segmented`); janela/diálogo, se houver, via `createPortal`.

- [ ] **Step 1:** implementar.
- [ ] **Step 2:** `npx tsc --noEmit` e `npx vite build` sem erro.
- [ ] **Step 3: conferir em cópia local** (servidor de teste, Playwright): enviar os três arquivos reais copiados para o scratchpad, abrir um grupo, copiar, baixar, cancelar; tela grande e 390 px; apagar os dados depois.
- [ ] **Step 4:** `node --test tests/*.test.ts` → nenhuma falha nova em relação às 41 de antes.
- [ ] **Step 5: Commit** `feat: aba de abatimentos em Anomalias`; push e PR só com o OK.
