# Caixaria sem pedido repetido — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O site reconhece os pedidos já feitos no Emissor Local e não deixa repeti-los sem confirmação.

**Architecture:** Uma importação única (rota de administrador) acrescenta o histórico do Emissor Local ao banco do site. A situação "já gerado" passa a olhar também as Cargas, avisa mudança de carro ou de local, e a tela exige confirmação para gerar de novo.

**Tech Stack:** Express 5, node:sqlite, React 19, TypeScript 7, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-14-caixaria-duplicatas-design.md`

## Global Constraints

- Repositório público: testes só com nomes, placas e números inventados.
- Importar só acrescenta: nada do que existe no site é alterado; importar duas vezes não muda nada.
- `statusPedidoHajan` não muda (nº do pedido JBS **ou** Inst. Filial). Ele também liga placa e Inst. Filial às Cargas; a regra mais estrita desfaria ligações existentes.
- Sem dependência nova. Rodar antes de cada commit: `npm test`, `npm run typecheck`.

## Review Focus

1. Arquivo que não é o `hajan_pedidos.db` (PDF, outro banco): erro 400 claro, nada gravado (Task 1).
2. Cópia de um banco em modo WAL, sem os arquivos `-wal`/`-shm`: abre ou recusa com mensagem, nunca erro 500 (Task 1).
3. Nº que existe no site com outra unidade ou data: conflito, não entra uma segunda linha (Task 1).
4. Uma linha quebrada no arquivo: conta como inválida e o resto entra (Task 1).
5. Pedido importado aberto no Histórico: clonar e baixar PDF funcionam (Task 5, conferência no navegador).

---

### Task 1: Ler e planejar a importação

**Files:**
- Create: `server/historicoEmissor.js`
- Modify: `server/emissorJbs.js` (exportar `TABELA_INSTRUCOES`)
- Test: `tests/historicoEmissor.test.ts`

**Interfaces:**
- Produces:
  - `lerHistorico(caminho: string): { semana: object[], clones: object[], instrucoes: object[] }` — abre com `readOnly: true`; lê as tabelas `pedidos_semana`, `pedidos_clonagem`, `instrucoes_jbs` com colunas explícitas (o banco local tem `data_registro`, que o do site não tem). Lança `{ status: 400 }` se o cabeçalho não for `SQLite format 3\0` ou faltar tabela.
  - `planejarImportacao(db, historico): { novos: string[], jaExistem: string[], conflitos: string[], invalidos: string[], semana: object[], clones: object[], instrucoes: object[] }` — as três últimas listas são só o que será gravado.
  - `importarHistorico(db, plano): { pedidos: number, instrucoes: number }` — uma transação (`BEGIN IMMEDIATE`); cria `emissor_instrucoes_jbs` se faltar; mantém o `criado_em` original.

A decisão é **por nº de pedido**, olhando `emissor_pedidos_semana` e `emissor_pedidos_clonagem` juntas:

| Situação do nº no site | Lista |
|---|---|
| não existe | `novos` |
| existe e toda sigla+embarque do arquivo já está no site (ou o site só tem o clone, com a mesma unidade) | `jaExistem` |
| existe com outra sigla ou embarque | `conflitos` |
| nº não é só dígitos, data fora de `AAAA-MM-DD`, `linhas` ou `payload` que não é JSON | `invalidos` |

Instruções: acrescenta só as chaves `(instrucao, inst_filial)` que faltam.

- [ ] **Step 1: Escrever os testes** com um banco-fixture criado no próprio teste (esquema local) e um banco do site em memória:

```ts
test('planeja só o que falta, decidindo pelo nº', ...)
// arquivo: 9001 (novo), 9002 (igual no site), 9003 (outra sigla no site)
assert.deepEqual([p.novos, p.jaExistem, p.conflitos], [['9001'], ['9002'], ['9003']]);

test('linha quebrada não derruba o resto', ...)   // payload '{' no 9004
assert.deepEqual([p.invalidos, p.novos], [['9004'], ['9001']]);

test('importar duas vezes não muda nada', ...)
assert.deepEqual(importarHistorico(db, planejarImportacao(db, h)), { pedidos: 0, instrucoes: 0 });
// e as linhas anteriores do site seguem iguais byte a byte

test('recusa arquivo que não é o banco do Emissor Local', ...)
assert.throws(() => lerHistorico(txt), { status: 400 });
assert.throws(() => lerHistorico(sqliteSemAsTabelas), { status: 400 });

test('cópia de banco em modo WAL não vira erro 500', ...)
// PRAGMA journal_mode=WAL, fechar, copiar só o .db: lê os pedidos ou lança status 400
```

- [ ] **Step 2:** `node --test tests/historicoEmissor.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** Implementar `server/historicoEmissor.js`.
- [ ] **Step 4:** Rodar de novo → PASS.
- [ ] **Step 5:** Commit `feat: lê o histórico do Emissor Local`.

### Task 2: Rota e tela de importação

**Files:**
- Modify: `server/emissorImportar.js`, `src/api.ts`, `src/screens/ImportPanel.tsx`
- Create: `src/screens/ImportarHistorico.tsx`
- Test: `tests/historicoEmissor.test.ts`

**Interfaces:**
- Consumes: as três funções da Task 1.
- Produces: `POST /api/emissor/importar/historico[?confirmar=1]`, corpo binário com `express.raw` (limite 20 MB). Resposta `{ novos, jaExistem, conflitos, invalidos, instrucoes: number, importado: boolean }`; sem `confirmar=1` nada é gravado. O arquivo vai para um nome aleatório em `os.tmpdir()` e é apagado em `finally`. Depois de importar: `marcarBaseAlterada`, como nas outras importações.

A rota fica sob `/emissor/importar` de propósito: `SO_GESTAO` (`server/equipes.js`) já a restringe a Administração e TI.

- [ ] **Step 1: Testes:**

```ts
assert.equal(podeAcessarApi('logistica', 'POST', '/emissor/importar/historico'), false);
assert.equal(podeAcessarApi('vendas', 'POST', '/emissor/importar/historico'), false);
// pela rota: sem confirmar → importado:false e banco intacto; com confirmar=1 → importado:true;
// corpo "abc" → 400; nenhum arquivo temporário sobra
```

- [ ] **Step 2:** Rodar → FAIL (404).
- [ ] **Step 3:** Rota, `api.emissorImportarHistorico(arquivo: File, confirmar: boolean)` e a seção "Histórico do Emissor Local" no painel do administrador: escolher arquivo → resumo (quantos entram, já existem, conflitos com os números, inválidos) → botão "Importar N pedidos".
- [ ] **Step 4:** `npm test && npm run typecheck` → PASS.
- [ ] **Step 5:** Commit `feat: importa o histórico do Emissor Local`.

### Task 3: Cargas contam como pedido feito e aviso de mudança

**Files:**
- Modify: `server/emissorJbs.js`, `server/emissorJbsMontagem.js`, `src/emissor/tipos.ts`
- Test: `tests/caixariaStatus.test.ts`

**Interfaces:**
- Produces:
  - `emitidosDasCargas(db, dias = 90): Emitido[]` em `server/emissorJbs.js` — `orders` com `type='CXS'`; Inst. Filial de `branch_instruction` e `branch_instruction_auto` (todos os números de 4+ dígitos); datas em `dataBr`; sigla vazia. Entra **só** na situação das rotas `/jbs/relatorio`, `/jbs/instrucoes` e `/jbs/instrucao`, nunca em `pedidosEmitidos` (que alimenta numeração e transporte).
  - `emitidoDoPayload` passa a devolver também `placas: Set<string>` e `transportadoras: Set<string>` (maiúsculas, das entregas).
  - `mudancasDoPedido(fonte: { instFilial, unidade, pedidosJbs, placas, transportadoras }, emitidos): string[]` em `server/emissorJbsMontagem.js`: junta as fontes por `(numero, sigla)` e, para cada pedido da mesma Inst. Filial, devolve `Pedido nº N: mudou …. Atualize o pedido.` (local de carregamento; senão placa; senão transportadora), como em `mudancas_pedido_gerado` do Emissor Local.
  - `StatusJbs.mudancas?: string[]`.

- [ ] **Step 1: Testes:**

```ts
assert.deepEqual(status.numeros, ['9001']);           // Inst. Filial só na carga
assert.equal(statusSemImportacaoNemCarga.tipo, 'pendente');
assert.match(mudancas[0], /9001.*placa AAA1A11 → BBB2B22/);
assert.match(mudancas[0], /local de carregamento de AAA para BBB/);
assert.deepEqual(mudancasDoPedido(mesmaFonte, emitidos), []);
assert.deepEqual(mudancasDoPedido(outraInstFilial, emitidos), []);
```

- [ ] **Step 2:** Rodar → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm test && npm run typecheck` → PASS.
- [ ] **Step 5:** Commit `feat: confere as Cargas e avisa mudança no pedido feito`.

### Task 4: Confirmação para gerar de novo

**Files:**
- Modify: `src/screens/emissor/ImportarJbs.tsx`, `src/styles` do componente

Com `status.tipo === 'gerado'`, "Carregar com o próximo nº" dá lugar a uma caixa "Gerar mesmo assim (já existe nº X)"; o botão só aparece marcada. "Só carregar entregas" continua (serve para atualizar o pedido). Vale para o grupo do relatório e para a instrução fechada. A caixa volta a desmarcada ao trocar de grupo ou de arquivo (`key` pelo grupo). `status.mudancas` aparece na `FaixaStatus`. "Provável" não bloqueia.

- [ ] **Step 1:** Implementar.
- [ ] **Step 2:** `npm run typecheck && npx vite build` → PASS.
- [ ] **Step 3:** Commit `feat: pede confirmação para gerar pedido repetido`.

### Task 5: Conferência com dados reais (sem entrar no repositório)

- [ ] Instância de teste (porta 8799, pastas em `data/inst`) com uma cópia do backup: enviar a cópia do `hajan_pedidos.db`, conferir o resumo, importar, repetir (0 novos).
- [ ] Importar um relatório de pedidos: grupos já feitos aparecem com o número e exigem a caixa.
- [ ] Próximo nº de CXS sugerido é maior que o último do Emissor Local.
- [ ] Abrir um pedido importado no Histórico: clonar e baixar PDF.
- [ ] Ligações de placa/Inst. Filial antes e depois da importação: nenhuma perdida.
- [ ] Apagar `data/inst` e a instância.

## Depois de publicar

Fazer a importação logo depois do deploy, **antes** de gerar qualquer caixaria.
