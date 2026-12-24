# Conferência dos abatimentos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Aba "Feitos" que mostra todos os abatimentos pedidos, se a JBS aceitou e se o valor saiu do boleto.

**Architecture:** O pedido guardado em `abat_pedidos` ganha a prova (`prova`), a data da resposta (`aceitoEm`) e a marca manual (`aMao`). A classificação é função pura no front; a tela nova só lê `painel.pedidos`.

**Tech Stack:** React, TypeScript, Node, SQLite (`node:sqlite`), `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-24-abatimentos-conferencia-design.md`

## Global Constraints

- Valores em centavos; `dinheiro` e `dataBr` de `src/abatimentos/regras`.
- Sem textos explicativos na tela; palavras simples; situação em cor **e** texto.
- No celular (≤640px) cada pedido vira um cartão, sem rolagem lateral; alvos de toque ≥44px.
- Testes só com dados fictícios (repositório público).
- Não exporta planilha, não envia nem responde e-mail.
- Um pull request por dia; enviar só com o ok do usuário.

## Review Focus

- Posição mais antiga ou igual à do registro não pode gerar prova (Tarefa 1).
- Resposta da JBS que chega depois de a posição já ter marcado "entrou" ainda grava `aceitoEm` (Tarefa 1).
- Pedido cancelado não ganha prova nem aparece em "Feitos" (Tarefas 1 e 2).
- Pedido das 22h (horário de Fortaleza) cai no dia certo do filtro de período (Tarefa 2).
- Cliente com nome longo e valor de milhões no celular não estoura o cartão (Tarefa 3, captura).

---

### Task 1: Guardar a prova e a resposta

**Files:**
- Modify: `server/abatimentos/abatimentos.js`, `server/abatimentos/abatimentosDoEmail.js`, `server/abatimentos/abatimentosRoutes.js`
- Test: `tests/abatimentos.test.ts`, `tests/abatimentosDoEmail.test.ts`

**Interfaces:**
- Produces: no pedido, `prova?: { em: string; quitado: number }`, `aceitoEm?: string`, `aMao?: boolean`.
- `marcarEntrou(db, id, { aceitoEm, aMao }?: { aceitoEm?: string; aMao?: boolean })`
- `pedidosSemResposta(db, nf)` substitui `pedidosDoEmailEmAberto`: não cancelados sem `aceitoEm`; havendo algum em aberto, só os em aberto.

- [ ] **Step 1: Testes que falham** em `tests/abatimentos.test.ts`:

```ts
const primeiro = (db: unknown) => painel(db, HOJE).pedidos[0];
const baixado = { ...titulo, quitado: 30000, saldo: 470000 };

test('a prova fica guardada depois que o boleto sai da posição', () => {
  const db = comDados();
  criarPedido(db, { titulo: T, aps: [A, B] }, 'ana', dia1);
  guardar(db, 'titulos', [baixado, outro], dia2);
  guardar(db, 'titulos', [outro], dia3);
  assert.deepEqual(primeiro(db).prova, { em: dia2.toISOString(), quitado: 30000 });
});

test('pedido já marcado à mão ganha a prova quando a posição mostra o desconto', () => {
  const db = comDados();
  const p = criarPedido(db, { titulo: T, aps: [A, B] }, 'ana', dia1);
  marcarEntrou(db, p.id, { aMao: true });
  assert.equal(primeiro(db).prova, undefined);
  guardar(db, 'titulos', [baixado, outro], dia2);
  assert.equal(primeiro(db).prova?.quitado, 30000);
});

test('posição antiga e pedido cancelado não geram prova', () => {
  const db = comDados();
  const p = criarPedido(db, { titulo: T, aps: [A] }, 'ana', dia2);
  guardar(db, 'titulos', [baixado, outro], dia1);
  assert.equal(primeiro(db).prova, undefined);
  cancelarPedido(db, p.id);
  guardar(db, 'titulos', [baixado, outro], dia3);
  assert.equal(primeiro(db).prova, undefined);
});

test('preparar o banco confere a posição atual nos pedidos antigos', () => {
  const db = comDados();
  criarPedido(db, { titulo: T, aps: [A, B] }, 'ana', dia1);
  db.prepare("UPDATE abat_linhas SET dados = ? WHERE tipo = 'titulos' AND dados LIKE ?").run(JSON.stringify(baixado), `%${T}%`);
  db.prepare("UPDATE abat_importacoes SET em = ? WHERE tipo = 'titulos'").run(dia2.toISOString());
  prepararAbatimentos(db);
  assert.equal(primeiro(db).prova?.quitado, 30000);
});
```

Em `tests/abatimentosDoEmail.test.ts`, no formato dos testes que já existem lá: `a resposta grava a data mesmo com o pedido já marcado pela posição` — depois de `buscar`, `assert.equal(pedido.aceitoEm, recebidaEmDaResposta.toISOString())`.

- [ ] **Step 2:** `node --test tests/abatimentos.test.ts tests/abatimentosDoEmail.test.ts` → os novos falham.
- [ ] **Step 3: Implementar.** Função `conferirProvas(db, titulos, em)`: para cada pedido não cancelado, sem `prova` e com `em > posicaoEm`, grava a prova se `quitado - quitadoBase >= total`. Chamada em `guardar` (tipo `titulos`, junto da troca de situação) e no fim de `prepararAbatimentos` (com `linhas(db,'titulos')` e `importadaEm`). `/pedidos/:id/entrou` passa `{ aMao: true }`; o e-mail passa `{ aceitoEm: m.recebidaEm.toISOString() }`.
- [ ] **Step 4:** mesmos testes → passam.
- [ ] **Step 5:** commit `feat: guarda a prova do abatimento no boleto e a resposta da JBS`.

### Task 2: Classificar e filtrar

**Files:**
- Create: `src/abatimentos/conferencia.ts`, `tests/abatimentosConferencia.test.ts`
- Modify: `src/abatimentos/tipos.ts` (os três campos novos em `Pedido`)

**Interfaces:**
- `type Conferencia = 'confirmado' | 'jbs' | 'aguardando' | 'conferir'`
- `conferenciaDe(p: Pedido): Conferencia` — `prova` → confirmado; senão `entrou` → jbs; `conferir` → conferir; senão aguardando.
- `filtrarFeitos(pedidos, f: { busca: string; de: string; ate: string }): Pedido[]` — sem cancelados, do mais novo ao mais antigo; busca sem acento em cliente, grupo e nota; `de`/`ate` `AAAA-MM-DD` inclusivos no dia de `criadoEm` em `America/Fortaleza`; vazio não filtra.
- `resumo(lista): Record<Conferencia, { quantos: number; total: number }>`

- [ ] **Step 1: Testes que falham:** `classifica pela prova e pela situação` (quatro casos); `não lista cancelado e ordena do mais novo`; `busca por cliente sem acento e por nota`; `pedido das 22h de Fortaleza fica no próprio dia` (`criadoEm: '2026-12-24T01:00:00Z'` entra com `ate: '2026-12-23'`); `soma por situação`.
- [ ] **Step 2:** `node --test tests/abatimentosConferencia.test.ts` → falha.
- [ ] **Step 3:** implementar as três funções.
- [ ] **Step 4:** → passa. **Step 5:** commit `feat: classifica os abatimentos feitos`.

### Task 3: Aba "Feitos"

**Files:**
- Create: `src/screens/abatimentos/Feitos.tsx`
- Modify: `src/screens/abatimentos/AbatimentosScreen.tsx`, `src/abatimentos.css`

**Interfaces:**
- Consumes: Tarefa 2; `Pedidos` já existente.
- Produces: `Feitos({ pedidos }: { pedidos: Pedido[] })`.

- [ ] **Step 1: Abas.** Adicionar `feitos` ("Feitos", contagem dos não cancelados). `Pedidos` passa a receber só `pedido` e `conferir`; vazio: "Nenhum pedido aguardando".
- [ ] **Step 2: Tela**, de cima para baixo:
  - quatro cartões-filtro (quantidade e soma): "Confirmado no boleto" (verde), "Só a JBS respondeu" (neutro), "Aguardando" (contorno), "Conferir" (`--warn`); botão com `aria-pressed`, tocar de novo mostra todos;
  - busca "Cliente ou nota", datas "De" e "Até", e linha "N pedidos · R$ total" do que está filtrado;
  - lista em colunas: cliente, nota, valor, pedido em, JBS aceitou ("sim, dd/mm" · "sim" · "marcado à mão" · "não"), saiu do boleto ("sim, dd/mm" · "sem prova" se feito · "ainda não" se aguardando · "conferir");
  - 50 linhas por vez com "Mostrar mais";
  - vazio "Nenhum abatimento pedido ainda"; sem resultado "Nada encontrado" com "Limpar filtros". Carregando e erro vêm da tela mãe.
- [ ] **Step 3:** `npm run build` sem erro; `npm test` com as mesmas falhas de antes (comparar por nome).
- [ ] **Step 4: Ver a tela.** Página de prévia local com dados fictícios (nome longo, valor de milhões, as quatro situações, lista vazia); capturas em 1280px e 390px; conferir sem rolagem lateral; apagar a prévia.
- [ ] **Step 5:** commit `feat: aba Feitos nos abatimentos`. Pedir o ok para enviar e abrir o PR para `acompanhamento`.
