# Emissão sem duplicar e sem PÇS por engano Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A emissão de pedidos recusa uma segunda emissão da mesma instrução (salvo confirmação) e recusa pedido de caixaria com produto fora de CXS/CHQ/SPG.

**Architecture:** Duas checagens em `POST /api/emissor/pedidos` (`server/emissorPedidos.js`). A de produtos é uma função pura nova em `server/emissorRegras.js`. A tela `GerarPedido.tsx` trata o novo 409 com uma confirmação e reenvia com `emitirMesmoAssim`.

**Tech Stack:** Node, Express, `node:test` (`npm test` = `node --test tests/*.test.ts`), React + TypeScript (`npm run typecheck`).

**Spec:** `docs/superpowers/specs/2026-12-21-emissao-sem-duplicar-e-sem-pcs-design.md`

## Global Constraints

- Regra de "já feito" é a de hoje (`pedidosJaFeitos`): bate o pedido JBS ou a Inst. Filial; não olha unidade nem data.
- Caixaria = categorias `CXS`, `CHQ`, `SPG`. Pedido só de PÇS ou só de ESC não muda.
- O lote (`semDuplicar: true`) continua bloqueando sem confirmação possível; `emitirMesmoAssim` não vale nele.
- Mensagens (texto exato):
  - 409: `a instrução já tem o pedido nº <n1>, <n2>` com corpo `{ error, duplicado: true, numeros: string[] }`.
  - 400: `produto(s) fora de caixaria: <código> – <descrição> (entrega <N>); ... Ajuste a categoria no cadastro antes de emitir.`
- Trabalhar numa branch nova (`fix/emissao-sem-duplicar`) em worktree a partir de `origin/acompanhamento`; o clone principal tem alterações sem commit em `feat/alertas-por-pessoa`. Para rodar testes: ligar `node_modules` por junção e copiar um `data/hajan.db` de teste (por exemplo de `qa-wt`); a suíte completa tem 41 falhas na base que dependem desse banco. Antes de remover o worktree, desfazer a junção de `node_modules` com `rmdir`.
- Não dar push nem abrir PR sem o ok do usuário.

## Review Focus

- Correção do próprio pedido (`substituir: true`, mesmo número): não pode virar 409 de duplicado.
- Reemitir com o mesmo número sem `substituir`: continua o 409 `já existe o pedido`, não o de duplicado.
- Pedido JBS que bate com outro número durante um `substituir`: 409.
- Entrega ESC sem produtos junto de entregas CXS: não é "produto fora".
- Produto com `categoria` enviada `CXS` e catálogo sem categoria: vale a enviada; sem categoria nenhuma, é fora.
- Pedido só PÇS (sem nenhum produto de caixaria): continua 200.

---

### Task 1: Recusar produto fora de caixaria (B1)

**Files:**
- Modify: `server/emissorRegras.js` (nova função exportada, junto de `categoriasDoPedido`)
- Modify: `server/emissorPedidos.js` (rota `POST /pedidos`, logo depois do `entregas.forEach` dos avisos de instrução e antes de `resumoPedido`, ~L363)
- Test: `tests/produtosForaDeCaixaria.test.ts` (novo) e `tests/emissaoSemDuplicar.test.ts` (novo, usa `montarApi` como `tests/numeracaoCargas.test.ts`)

**Interfaces:**
- Produces: `produtosForaDeCaixaria(entregas): Array<{ entrega: number; codigo: string; descricao: string }>` em `server/emissorRegras.js`. `entregas` é a lista já montada na rota (`{cliente, destino, produtos: [{codigo, descricao, categoria}]}`); `entrega` é o número da entrega a partir de 1. Devolve `[]` quando nenhum produto de entrega não ESC é de caixaria, ou quando todos são.

- [ ] **Step 1: Escrever os testes que falham**
  - Em `tests/produtosForaDeCaixaria.test.ts` (importa de `../server/emissorRegras.js`), com entregas mínimas: `produtosForaDeCaixaria só vale para pedido com algum produto de caixaria` (só PÇS → `[]`; só ESC → `[]`), `lista o produto de categoria vazia ou PÇS ao lado de CXS` (CXS + `{codigo:'T-2',descricao:'OUTRO',categoria:''}` na entrega 2 → `[{entrega:2,codigo:'T-2',descricao:'OUTRO'}]`), `ignora entrega ESC sem produtos` (ESC + CXS → `[]`), `todos CXS, CHQ ou SPG → []`.
  - Em `tests/emissaoSemDuplicar.test.ts`: `pedido de caixaria com produto sem categoria volta 400 citando o código` (`corpo` copiado de `numeracaoCargas.test.ts`, segunda entrega com produto `T-2` sem `categoria`, sem linha no catálogo → status 400 e `error` casando `/fora de caixaria: T-2 – /`) e `pedido de caixaria sem esse produto emite` (200).

- [ ] **Step 2: Rodar e ver falhar:** `node --test tests/produtosForaDeCaixaria.test.ts tests/emissaoSemDuplicar.test.ts`; esperado: FAIL (função não existe; rota devolve 200).

- [ ] **Step 3: Implementar** `produtosForaDeCaixaria` em `server/emissorRegras.js` (usa `ehEsc` e `categoriaDoProduto` do próprio arquivo) e, na rota, `const fora = produtosForaDeCaixaria(entregas); if (fora.length) throw erro400(...)` com a mensagem das Global Constraints.

- [ ] **Step 4: Rodar e ver passar:** os dois arquivos; esperado: PASS.

- [ ] **Step 5: Commit**
```bash
git add server/emissorRegras.js server/emissorPedidos.js tests/produtosForaDeCaixaria.test.ts tests/emissaoSemDuplicar.test.ts
git commit -m "fix: caixaria recusa produto fora de CXS, CHQ e SPG"
```

### Task 2: Bloquear a mesma instrução em qualquer emissão (A1)

**Files:**
- Modify: `server/emissorPedidos.js` (bloco `if (bruto.semDuplicar === true)`, ~L279)
- Modify: `src/api.ts` (`PedidoEnvio`, ~L268)
- Modify: `src/screens/emissor/GerarPedido.tsx` (`gerar`, ~L29-60)
- Test: `tests/emissaoSemDuplicar.test.ts`; ajustar `tests/numeracaoCargas.test.ts` (o trecho "pelo formulário continua podendo", ~L41)

**Interfaces:**
- Consumes: `pedidosJaFeitos(entregasBrutas): Promise<string[]>` de `server/emissorJbs.js` (já importada na rota).
- Produces: campo de corpo `emitirMesmoAssim?: boolean` em `PedidoEnvio`; resposta 409 `{ error: 'a instrução já tem o pedido nº ...', duplicado: true, numeros: string[] }`.

- [ ] **Step 1: Escrever os testes que falham** em `tests/emissaoSemDuplicar.test.ts` (mesmo `corpo` do teste do lote, com `jbs: { pedido_jbs: '81234567', inst_filial: '587654' }` e números 9200+ para não colidir com os outros arquivos)
  - `a segunda emissão da mesma instrução volta 409 duplicado com os números`: 1ª com número X → 200; 2ª com número Y → 409, `duplicado === true`, `numeros` igual a `[X]`, `error` casando `/já tem o pedido nº X/`.
  - `com emitirMesmoAssim o segundo sai`: mesma 2ª com `emitirMesmoAssim: true` → 200.
  - `corrigir o próprio pedido não é duplicado`: reemitir o número X com `substituir: true` → 200.
  - `mesmo número sem substituir continua dando "já existe o pedido"`: reemitir X sem `substituir` → 409 com `existe === true` e sem `duplicado`.
  - `substituir ainda bloqueia quando a instrução já está em outro número`: emitir Z com outra instrução; reemitir Z com `substituir: true` mas com o `jbs` da instrução de X → 409 duplicado com `numeros` igual a `[X]`.
  - `o lote ignora emitirMesmoAssim`: com `semDuplicar: true` e `emitirMesmoAssim: true` → 409.
  - Em `tests/numeracaoCargas.test.ts`, trocar o último `assert` do segundo teste: sem a flag, o formulário agora dá 409 `duplicado`; com `emitirMesmoAssim: true` dá 200.

- [ ] **Step 2: Rodar e ver falhar:** `node --test tests/emissaoSemDuplicar.test.ts tests/numeracaoCargas.test.ts`; esperado: FAIL nos casos de 409 duplicado.

- [ ] **Step 3: Implementar na rota** a checagem em toda emissão: `feitos = (await pedidosJaFeitos(entregasBrutas)).filter((n) => n !== numero)` (o próprio número fica de fora: quem trata é o 409 `já existe o pedido` mais abaixo); pular só quando `bruto.emitirMesmoAssim === true && bruto.semDuplicar !== true`; resposta 409 conforme Global Constraints.

- [ ] **Step 4: Rodar e ver passar:** os dois arquivos; esperado: PASS.

- [ ] **Step 5: Tela.** Em `PedidoEnvio` (`src/api.ts`) acrescentar `emitirMesmoAssim?: boolean` com comentário "Confirmado pelo operador: emitir mesmo com a instrução já tendo pedido". Em `GerarPedido.tsx`, no `catch` do `emitir()`: se a mensagem começa com `a instrução já tem o pedido nº` e o operador confirma (`window.confirm("A instrução já tem o pedido nº X. Emitir outro mesmo assim?")`, com X tirado da mensagem), reenvia com `emitirMesmoAssim: true`; não confirma, sai sem erro extra. O fluxo atual de `substituir` fica igual. Verificar: `npm run typecheck`; esperado: sem erros.

- [ ] **Step 6: Conferência na tela** (cópia de teste do banco, nunca o servidor de produção): emitir um pedido, tentar emitir outro com a mesma instrução, ver a pergunta; "Cancelar" não emite, "OK" emite.

- [ ] **Step 7: Rodar a suíte completa e comparar com a base:** `npm test`; esperado: as mesmas 41 falhas da base e nenhuma nova. Se algum teste existente falhar por emitir duas vezes a mesma instrução ou por produto sem categoria em pedido de caixaria, corrigir o teste (mantendo a intenção dele) e registrar.

- [ ] **Step 8: Commit**
```bash
git add server/emissorPedidos.js src/api.ts src/screens/emissor/GerarPedido.tsx tests/emissaoSemDuplicar.test.ts tests/numeracaoCargas.test.ts
git commit -m "fix: emissão recusa a mesma instrução duas vezes sem confirmação"
```

## Self-review

- **Cobertura da spec:** A1 (Task 2: checagem em toda emissão, `emitirMesmoAssim`, confirmação na tela, lote igual), B1 (Task 1: recusa com mensagem e entrega), correção do próprio pedido (teste na Task 2), PÇS e ESC sem mudança (Task 1).
- **Desvio da spec:** a spec diz "com `substituir`, o próprio número não conta"; o plano tira o próprio número sempre. Sem `substituir`, o próprio número é tratado pelo 409 "já existe o pedido", que a tela já conhece. O efeito para o operador é o mesmo e evita pedir confirmação do tipo errado.
- **Tipos:** `produtosForaDeCaixaria` devolve `{entrega, codigo, descricao}`; a mensagem da rota usa esses três campos. `numeros: string[]` na resposta é o que `pedidosJaFeitos` devolve.
