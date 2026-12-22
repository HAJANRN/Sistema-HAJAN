# Botão Anomalia abre a CE — plano

> Execução nesta sessão (superpowers:executing-plans).

**Goal:** do card da entrega, abrir a CE da anomalia já preenchida.
**Architecture:** campos novos de texto em `anomalias`, preenchidos ao salvar a entrega; `montarCe` monta o modelo completo; o App mostra `FichaAnomalia` por cima do pedido (sem trocar de rota).
**Tech Stack:** React/TS, Express, node:sqlite, `node --test`.
**Spec:** docs/superpowers/specs/2026-12-22-anomalia-abrir-ce-pelo-card-design.md

## Global Constraints
- Campo sem dado fica "___". Revenda vazia não aparece. Sem textos explicativos nas telas.
- Preenchimento automático só em campo vazio. Número repetido avisa, não bloqueia. Sistema não envia e-mail.

## Review Focus
- Entrega sem nota de venda: salva como hoje, sem botão de CE.
- Salvar de novo: não apaga o que foi digitado na CE.
- Trocar de tela com a CE aberta: a CE fecha.
- Celular: campos novos sem rolagem lateral.
- Anomalia encerrada/cancelada: não recriada.

## Task 1: campos e texto da CE
Files: `server/anomalias.js` (COLUNAS_NOVAS, EDITAVEIS), `server/anomaliaDaEntrega.js`, `src/anomalias/ce.ts`, `src/anomalias/regras.ts`; testes da CE e da entrega.
Produces: colunas TEXT `ce_destinatario, data_embarque (AAAA-MM-DD), carga, motivo_devolucao, racc, entrega_desc, ocorrido, revenda, anexos`, também em `DadosCe` e `Anomalia`.
- [ ] Testes: `montarCe` traz "At. Sr.", "Embarque TCM 28/08/2026.", "Motivo Devolução", "4ª entrega: NF 74469 (cliente, cidade)", ocorrido, revenda (só se houver), lista de anexos padrão (com recibo se revenda); salvar a entrega preenche `entrega_desc, ocorrido, motivo_devolucao, carga, data_embarque`.
- [ ] Ver falhar, implementar, ver passar.

## Task 2: ficha e número da CE
Files: `server/anomalias.js`, `server/anomaliasRoutes.js`, `src/api.ts`, `src/screens/anomalias/CeAnomalia.tsx`; teste de anomalias.
Produces: `daEntrega(pedidoId, entregaSeq, db) -> Anomalia[]` (GET `/api/anomalias/da-entrega?pedido=&seq=`); `outrasNfsComACe(ce, id, db) -> string[]`; `ultimoDestinatario(db) -> string`; GET `proxima-ce` devolve `{ ce, destinatario }`; PUT devolve também `ceRepetida: string[]`.
- [ ] Testes das três funções; ver falhar, implementar, ver passar.
- [ ] Campos novos na ficha e aviso "Número já usado na NF …".

## Task 3: botão no card
Files: `src/screens/OrderDetail.tsx`, `src/App.tsx`, `src/screens/anomalias/FichaAnomalia.tsx`, CSS.
Produces: `OrderDetail onAbrirCe(id: number)`; `FichaAnomalia` props `rotuloVoltar?: string`, `irParaCe?: boolean`.
- [ ] Botão "Salvar e abrir CE"; "Abrir CE" por NF quando já salva; "Voltar ao pedido".
- [ ] typecheck, build, testes (comparar com as falhas que já existiam) e conferência no navegador em computador e celular.
