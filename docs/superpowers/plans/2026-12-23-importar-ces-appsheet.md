# Importar CEs do AppSheet: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trazer para a aba Anomalias as CEs do AppSheet criadas de 15/11/2026 em diante.

**Architecture:** As telas do AppSheet são lidas para um JSON fora do repositório. Um módulo do servidor planeja e grava a importação direto no banco (sem passar pelas rotas que notificam), e um botão em Anomalias mostra a prévia e confirma.

**Tech Stack:** Node + node:sqlite, Express, React + TypeScript, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-23-importar-ces-appsheet-design.md`

## Global Constraints

- Corte: só registros com `criadaEm` >= `2026-11-15` (horário de Brasília).
- No AppSheet: só leitura. Nada é criado, editado nem enviado.
- O JSON tem dados de clientes: fica em `C:\Users\Trabalho\Desktop\sistemas_Hajan\importacao-appsheet\`, nunca no git. Testes usam dados fictícios.
- Telas sem texto explicativo.
- Importar só Administração e TI; sem notificações; cópia do banco antes de gravar.
- Commit, push e PR só com o ok da pessoa usuária.

## Review Focus

- NF que não está em `notas_drive`: a CE entra assim mesmo, com `chave_nf` vazia (Task 1).
- CE já no HAJAN com outra NF: ignorada com o motivo, nada é sobrescrito (Task 1).
- Valor negativo ou absurdo vindo do AppSheet: o campo fica vazio e a observação avisa, o resto entra (Task 1).
- O mesmo arquivo importado duas vezes: nada duplica (Task 1).
- Arquivo errado ou JSON quebrado: erro claro (400) e nada gravado (Task 2).

## Formato do arquivo

```ts
{ versao: 1, registros: Array<{
  id: string;            // chave da linha no AppSheet
  ce: string;            // "1134/26" ou "" (Pendente N)
  criadaEm: string;      // ISO
  nf: string; cliente: string; motivo: string;
  status: string;        // "CE criada" | "CE Enviada" | "RAAC recebida" | "AP recebida"
  emailEnviado: boolean;
  datas: { ceEnviada?: string; raac?: string; ap?: string };
  ra: string; ap: string; destinatario: string; planta: string; placa: string; motorista: string;
  transportadora: string; pedido: string; nfDevolucao: string; dataDevolucao: string;
  dataEmbarque: string; racc: string; valorFaturado: number | null;
  itens: Array<{ produto: string; faturado_kg: number | null; quebra_kg: number | null; preco: number | null }>;
  parcelas: Array<{ data: string; valor: number | null }>;
  revenda: string; observacoes: string;
}> }
```

---

### Task 1: Regras da importação

**Files:**
- Create: `server/importarAppSheet.js`
- Modify: `server/anomalias.js` (coluna `appsheet_id: "TEXT NOT NULL DEFAULT ''"` em `COLUNAS_NOVAS`; exportar `notaPeloNumero`)
- Test: `tests/importarAppSheet.test.ts` (banco em memória como em `tests/anomalias.test.ts`)

**Interfaces:**
- Consumes: `notaPeloNumero(numero, db)`, `atualizarAnomalia(id, campos, db)`, `ETAPAS`, `proximaNumeroCe(db, hoje)`.
- Produces: `importarCes(arquivo, { gravarDeFato: boolean }, db) -> { criar: Item[], completar: Item[], ignorar: Item[] }`, `Item = { ce: string, nf: string, cliente: string, motivo?: string }`. Arquivo inválido lança erro com `status = 400`.

Regras que o módulo fixa:
- Etapa: `AP recebida`→`ap_recebida`; `RAAC recebida`→`ra_recebida`; `CE Enviada`→`ce_enviada`; `CE criada`→`ce_enviada` se `emailEnviado`, senão `aviso`; outro status → ignorar "status desconhecido".
- `datas`: `aviso` = `criadaEm`; demais = as do arquivo; sem data, repete a anterior.
- Tipo: "Falta de peso"→`quebra_peso`; "Falta de peças"→`troca_falta_peca`; "Sobra de peso"→`sobra_peso`; "Sobra de peça(s)"→`sobra_peca`; "Qualidade"→`qualidade`; "Validade"→`validade`; resto→`outro`. O motivo original vai na observação.
- Casamento, nesta ordem: `appsheet_id`; mesma `ce` e `nf`; mesma `nf` e tipo, aberta e sem `ce`. Mesma `ce` com outra `nf` → ignorar.
- Existente: só preenche vazios; etapa só avança; `appsheet_id` é gravado.
- Parcelas, revenda e o sufixo "Semana NN" entram em `observacoes` (limite 2000).
- Grava tudo numa transação.

- [ ] **Step 1: Testes que falham** em `tests/importarAppSheet.test.ts`:
  - `corta o que é anterior a 15/11`: `2026-11-14T23:00:00-03:00` ignorado, `2026-11-15T00:30:00-03:00` criado.
  - `sem gravarDeFato não grava nada`: contagem 0 e `criar.length === 1`.
  - `mapeia status e e-mail enviado para a etapa`: os cinco casos acima.
  - `NF fora das notas entra sem chave`.
  - `importar duas vezes não duplica`: contagem 1; segunda chamada com `criar.length === 0`.
  - `não sobrescreve o digitado nem volta etapa`: placa "AAA1A11" e `ra_recebida` permanecem; pedido vazio é preenchido.
  - `mesma CE com outra NF é ignorada`.
  - `valor negativo fica vazio e é anotado`: `valorFaturado: -197900` → `null`, observação contém "conferir".
  - `próxima CE segue da maior importada`: após "1134/26", `proximaNumeroCe(db, new Date('2026-12-23'))` é `'1135/26'`.
- [ ] **Step 2:** `node --test tests/importarAppSheet.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** mesmo comando → PASS; `node --test tests/anomalia*.test.ts` → PASS.
- [ ] **Step 5:** Commit `feat: regras de importação das CEs do AppSheet`.

### Task 2: Rota e botão

**Files:**
- Modify: `server/anomaliasRoutes.js`, `src/api.ts`, `src/screens/AnomaliasNfScreen.tsx`
- Create: `src/screens/anomalias/ImportarAppSheet.tsx`
- Test: `tests/importarAppSheet.test.ts`

**Interfaces:**
- Consumes: `importarCes`, `soGestao`, `backupDoBanco` (`server/emissorImportar.js`).
- Produces: `POST /api/anomalias/importar-appsheet?gravar=0|1`, corpo = o arquivo em `application/octet-stream` (limite 5 MB, `express.raw`, como a rota de arquivos); `api.anomaliaImportarAppSheet(arquivo: File, gravar: boolean)`.

- [ ] **Step 1:** Teste que falha: `JSON quebrado ou sem versao 1 dá 400` sobre `importarCes`.
- [ ] **Step 2:** Rodar → FAIL.
- [ ] **Step 3:** Rota (copia o banco só com `gravar=1`) e componente: seletor de arquivo, três contagens com a lista e os motivos, botão "Importar". Aparece só para Administração e TI, junto de `CesLidas`.
- [ ] **Step 4:** Testes, `npx tsc --noEmit` e `npx vite build` → sem erros. Conferir a tela num servidor local com um arquivo fictício.
- [ ] **Step 5:** Commit `feat: importar CEs do AppSheet em Anomalias`.

### Task 3: Ler o AppSheet e conferir

**Files:**
- Create (fora do git): `C:\Users\Trabalho\Desktop\sistemas_Hajan\importacao-appsheet\ces.json`

- [ ] **Step 1:** No Chrome, ler "Controle de anomalias" (status, datas, RA, AP, parcelas), "Criação de CE" (dados) e o detalhe de cada CE (produtos), só registros a partir de 15/11, em blocos.
- [ ] **Step 2:** Conferir: quantidade por status igual à do AppSheet; `id` sem repetição; toda CE com NF e cliente.
- [ ] **Step 3:** Sortear 10 CEs e comparar campo a campo com a tela.
- [ ] **Step 4:** Importar numa cópia local do banco e conferir as contagens da prévia.
- [ ] **Step 5:** Com o PR no ar, a pessoa usuária escolhe o arquivo, confere a prévia e confirma.
