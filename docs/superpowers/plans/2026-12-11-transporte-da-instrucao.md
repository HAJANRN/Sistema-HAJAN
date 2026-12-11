# Transporte da instrução: plano

**Spec:** `docs/superpowers/specs/2026-12-11-transporte-da-instrucao-design.md`

1. `server/transporteInstrucao.js` (+ `tests/transporteInstrucao.test.ts`):
   `instrucoesComTransporte(pedidos)`, `juntarTransporte(instrucoes, emitidos)`,
   `atualizarTransporte(db, emitidos, ler)`, `lerTransporte(db)`, `transporteDoPedido(pedido, linhas, rotas)`.
2. `server/store.js`: `refreshAutoFields` usa a instrução por último; o pedido ganha `instrucaoTransporte`.
3. `server/driveInstrucoes.js`, `server/index.js`: atualizar depois de cada leitura da pasta.
4. Tela: `src/types.ts`, `Dashboard.tsx`, `TransporteCartao.tsx`.
5. `docs/instrucoes-gmail.md`: primeira rodada com `DIAS: 60`.

Atenção na revisão: PDF sem placa/motorista; PDF corrigido que troca o caminhão; mesmo número em
duas unidades; pedido sem peso; PDF que sai da janela de 60 dias não pode apagar o que já preencheu.
