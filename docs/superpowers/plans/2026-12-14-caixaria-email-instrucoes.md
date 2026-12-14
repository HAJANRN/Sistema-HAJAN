# E-mail das instruções — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Goal:** Copiar o texto do pedido de instruções e baixar o PDF de controle.

**Spec:** `docs/superpowers/specs/2026-12-14-caixaria-email-instrucoes-design.md`

## Global Constraints
- Repositório público: testes só com dados inventados.
- Sem dependência nova (pdfkit já existe). `npm test`, `npm run typecheck`, `npx vite build`.

## Review Focus
1. Cliente ou itens muito longos: a linha cresce e a página quebra sem sobrepor.
2. Instrução sem número: aparece desmarcada.
3. Mesma instrução com várias datas: uma linha no e-mail, um quadro por data no PDF.
4. Produto fora do cadastro: o aviso aparece na tela antes de enviar.
5. Navegador sem permissão de copiar: o texto continua visível para selecionar.

### Task 1: Dados
**Files:** Modify `server/emissorJbsMontagem.js`, `server/emissorJbs.js`; Test `tests/solicitacaoInstrucoes.test.ts`
- `analisarRelatorio(...).instrucoes[].linhas`: ordenadas pela Escala, campos `escala, pedidoJbs, operacao, cliente, destino, itens, peso, valor, situacao`; `itens` = "1.500 kg 372367 - Cupim Congelado, ...".
- `POST /jbs/relatorio` marca `pdfRecebido: boolean` em cada instrução.

### Task 2: Texto e PDF
**Files:** Create `src/emissor/solicitacao.ts`, `server/solicitacaoPdf.js`; Modify `server/emissorJbs.js`
- `textoDaSolicitacao(instrucoes, { hora, assinatura }): string`
- `gerarSolicitacaoPdf({ data, grupos }): Promise<Buffer>` e `POST /jbs/solicitacao` (JSON, valida e devolve o PDF; 400 sem grupos).

### Task 3: Tela
**Files:** Create `src/screens/emissor/SolicitarInstrucoes.tsx`; Modify `ImportarJbs.tsx`, `src/api.ts`, `src/emissor/tipos.ts`, `src/moderno.css`
- Conferir no navegador com o relatório real e comparar o PDF com o modelo.
