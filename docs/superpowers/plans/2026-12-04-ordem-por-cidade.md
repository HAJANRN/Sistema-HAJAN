# Ordem de entrega por cidade — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Botão na etapa 3 da Montagem PÇS que ordena as paradas por cidade, saindo da cidade da unidade da carga (campo Rota), de vizinha mais próxima em vizinha mais próxima.

**Architecture:** Tabela de municípios (IBGE: nome, UF, lat, lon) num módulo TS carregado sob demanda (`import()` no clique). Função pura de ordenação no front. O servidor só passa a mandar no panorama a cidade/UF de cada unidade (`cad_unidades`).

**Tech Stack:** React + TS (Vite), Node/Express + node:sqlite, `node --test` com TS.

**Spec:** `docs/superpowers/specs/2026-12-04-ordem-por-cidade-design.md`

## Global Constraints
- Coordenada só da lista de municípios do IBGE; cidade da unidade só do cadastro de unidades. Nada inventado.
- Nome de cidade comparado sem acento, sem maiúscula, espaços normalizados, **sempre com a UF**.
- Só reordena no clique; arrastar/setas continuam iguais; "Ordenar pelo histórico" continua.
- Escritório ("ESC …", "SEM DESTINO") no fim. Cidade sem coordenada no fim, na ordem em que estava, com aviso.
- Sem saída conhecida: não reordena e diz o que falta (ex.: "Cadastre a cidade da unidade RED").
- Testes com dados fictícios para lojas/clientes; nomes reais de municípios são dado público e podem aparecer.
- Arquivos de `src/` e `tests/` em LF ao copiar para o clone; não commitar `.env.local`.

## Review Focus
- Cidade com mesmo nome em UFs diferentes (ex.: "SANTA LUZIA" RN × PB): tem que usar a UF → teste na Task 1.
- Parada com cidade escrita diferente ("Macaiba", "MACAÍBA ", "macaíba") → mesma cidade → teste na Task 1.
- Rota digitada em minúscula ou com espaço ("red ") → acha RED → teste na Task 3.
- Carga com uma parada só, ou todas na mesma cidade → ordena sem erro (só histórico) → teste na Task 2.
- Banco sem `cad_unidades` (instância antiga) → panorama continua respondendo com `unidades: []` → teste na Task 3.

---

### Task 1: Tabela de municípios e busca de coordenada

**Files:**
- Create: `scripts/gerar-municipios.mjs` (lê `municipios.csv` + `estados.csv` passados por argumento, escreve o módulo)
- Create: `src/montagem/municipios.ts` (gerado; cabeçalho com a fonte e a data)
- Create: `src/montagem/coordenadas.ts`
- Test: `tests/coordenadas.test.ts`

**Fonte:** repositório público `kelvins/municipios-brasileiros` (`csv/municipios.csv`: `codigo_ibge,nome,latitude,longitude,…,codigo_uf`; `csv/estados.csv`: `codigo_uf,uf,…`), derivado do IBGE. Baixar os dois CSV para uma pasta vazia no scratchpad, ler antes de usar, e gerar. Formato gerado: `export const MUNICIPIOS: readonly [nome: string, uf: string, lat: number, lon: number][]` (lat/lon com 4 casas).

**Interfaces:**
- Produces:
  - `chaveCidade(cidade: string | null | undefined, uf: string | null | undefined): string | null` — `"MACAIBA|RN"`; null se faltar cidade ou UF.
  - `type Coordenada = { lat: number; lon: number }`
  - `criarBuscaCoordenada(tabela: readonly (readonly [string, string, number, number])[]): (cidade, uf) => Coordenada | null`
  - `distanciaKm(a: Coordenada, b: Coordenada): number` (haversine, raio 6371)

- [ ] **Step 1: Teste que falha** (`tests/coordenadas.test.ts`)
  - `chaveCidade(' macaíba ', 'rn') === 'MACAIBA|RN'`; `chaveCidade('NATAL', null) === null`.
  - Com tabela fictícia `[['Santa Luzia','RN',-6.0,-36.0],['Santa Luzia','PB',-7.0,-36.9]]`: busca `('SANTA LUZIA','PB')` dá lat -7.0; `('Santa Luzia','CE')` dá null.
  - `distanciaKm({lat:0,lon:0},{lat:0,lon:1})` ≈ 111.19 (±0.1).
  - Com a tabela real `MUNICIPIOS`: acha `('REDENÇÃO','PA')`, `('Macaíba','RN')`, `('NATAL','RN')`; `('NATAL','PA')` dá null; tem mais de 5500 linhas.
- [ ] **Step 2:** `node --test tests/coordenadas.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** Gerar `municipios.ts` com o script e escrever `coordenadas.ts`.
- [ ] **Step 4:** Rodar o teste → PASS.
- [ ] **Step 5:** Commit (`scripts/gerar-municipios.mjs`, `src/montagem/municipios.ts`, `src/montagem/coordenadas.ts`, `tests/coordenadas.test.ts`).

### Task 2: Ordenação por distância

**Files:**
- Create: `src/montagem/ordemPorCidade.ts`
- Test: `tests/ordemPorCidade.test.ts`

**Interfaces:**
- Consumes: `Coordenada`, `chaveCidade`, `distanciaKm` (Task 1).
- Produces:
  ```ts
  ordenarPorDistancia<T extends { chave: string; nome: string; cidade: string | null; uf: string | null }>(
    paradas: T[],
    saida: Coordenada,
    coordenadaDe: (cidade: string | null, uf: string | null) => Coordenada | null,
    posicaoDe: (parada: T) => number | null,   // posição média do histórico
    ehEscritorio: (nome: string) => boolean,
  ): { paradas: T[]; semCoordenada: string[] }  // semCoordenada: "CIDADE/UF" (ou "sem cidade"), sem repetir
  ```
  Algoritmo: separa escritório e sem coordenada; agrupa o resto por `chaveCidade`; a partir de `saida`, escolhe sempre a cidade mais próxima do ponto atual (empate: a que aparecia antes); dentro da cidade, `posicaoDe` crescente, nulos no fim mantendo a ordem original (sort estável). Resultado: cidades ordenadas, depois sem coordenada, depois escritório.

- [ ] **Step 1: Teste que falha**, com coordenadas fictícias (`A` em lon 0, `B` em lon 1, `C` em lon 2, saída em lon 3; todas lat 0):
  - Paradas `[a1(A), c1(C), b1(B), a2(A)]` → ordem `c1, b1, a1, a2`.
  - Dentro de A: `a1` posição 0.8, `a2` posição 0.2 → `a2` antes de `a1`; com `a3` sem posição → `a3` no fim de A.
  - Parada com cidade `X/ZZ` sem coordenada e parada `ESC JBS Natal` → saem nessa ordem no fim; `semCoordenada` = `['X/ZZ']`.
  - Uma parada só → volta ela; lista vazia → `{ paradas: [], semCoordenada: [] }`.
  - Não altera o array recebido.
- [ ] **Step 2:** `node --test tests/ordemPorCidade.test.ts` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit.

### Task 3: Unidades no panorama e saída da carga

**Files:**
- Modify: `server/montagemPcs.js` (`panorama`, ~l.360)
- Modify: `src/api.ts` (`PanoramaPcs`)
- Modify: `src/montagem/ordemPorCidade.ts` (função de saída)
- Test: `tests/montagemPcs.test.ts`, `tests/ordemPorCidade.test.ts`

**Interfaces:**
- Produces:
  - Panorama ganha `unidades: { sigla: string; nome: string; cidade: string | null; uf: string | null }[]` — de `cad_unidades WHERE ativo = 1`; `[]` se a tabela não existir.
  - `saidaDaCarga(rota: string | null, unidades: UnidadePcs[], coordenadaDe): { ok: true; coordenada: Coordenada; rotulo: string } | { ok: false; motivo: string }`
    - `rotulo`: `"RED – Redenção/PA"` (sigla – cidade/UF como no cadastro).
    - motivos (texto exato): rota vazia → `"Escolha a rota (unidade de saída) na etapa 1."`; sigla fora do cadastro → `"A unidade RED não está no cadastro de unidades."`; sem cidade/UF → `"Cadastre a cidade e a UF da unidade RED."`; cidade não achada → `"Cidade da unidade RED (X/UF) não achada na lista do IBGE."`
    - Sigla comparada com `trim().toUpperCase()`.

- [ ] **Step 1: Testes que falham**
  - `montagemPcs.test.ts`: com `cad_unidades` contendo `RED` (cidade `Redenção`, UF `PA`), `panorama(db).unidades` contém `{ sigla: 'RED', cidade: 'Redenção', uf: 'PA' }`; com banco sem a tabela, `unidades` é `[]`.
  - `ordemPorCidade.test.ts`: `saidaDaCarga(' red ', …)` acha RED; cada um dos quatro motivos acima.
- [ ] **Step 2:** Rodar os dois → FAIL.
- [ ] **Step 3:** Implementar (usar o mesmo `tabelaExiste` de `cadastros.js` ou equivalente local).
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit.

### Task 4: Botão na tela

**Files:**
- Modify: `src/screens/MontagemPcsScreen.tsx` (etapa 3, ao lado de "Ordenar pelo histórico", ~l.983)

**Interfaces:**
- Consumes: `saidaDaCarga`, `ordenarPorDistancia` (Tasks 2–3), `criarBuscaCoordenada` + `MUNICIPIOS` via `await import('../montagem/municipios')` no clique, `dados.unidades`, `lojaPorChave(...).posicao_media`, `ehEscritorio`.
- Texto do botão: com saída conhecida `"Ordenar por distância (saída RED – Redenção/PA)"`; sem saída `"Ordenar por distância"`. Desabilitado com menos de 2 paradas.
- Clique: se `ok: false`, mostra `motivo` num `<p className="alert">` da etapa 3 e não mexe na ordem; se `ok`, aplica via `alterarParadas` e, se `semCoordenada` não estiver vazio, mostra `"Sem localização, ficaram no fim: X/UF, Y/UF."`. O aviso some na próxima alteração das paradas.

- [ ] **Step 1:** Implementar.
- [ ] **Step 2:** `npx tsc --noEmit -p .`, `npm run build`, `npm test` → tudo verde.
- [ ] **Step 3:** Conferir na instância local (porta 8799): com rota sem cidade aparece o aviso; com uma unidade preenchida localmente (só na cópia de teste) a ordem sai de vizinha em vizinha e dá para arrastar depois.
- [ ] **Step 4:** Commit.

### Task 5: Publicar e preencher as unidades

- [ ] PR para `acompanhamento`; pedir ao usuário antes de juntar; conferir deploy no Railway.
- [ ] Mostrar ao usuário a lista proposta de cidade/UF das unidades usadas em PÇS (TCM, ATO, RED, MRB, ITB, AFT, ANF, LIF) e só gravar no cadastro de produção depois do "sim" dele; o que ele não confirmar fica vazio.
