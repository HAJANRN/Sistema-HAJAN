# Calendário de Cargas: redesenho — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (execução nativa, escolhida pelo usuário).

**Goal:** Trocar os cartões do calendário por um mês em volume (número, total, barra, pontos de ação) com painel do dia e aba "A agendar", como no desenho.

**Architecture:** Lógica pura nova em `src/cargas/calendario.ts` (testada); a tela se divide em `CalendarioMes.tsx`, `PainelDoDia.tsx` e o contêiner `CarrosCalendario.tsx`; estilos do calendário reescritos em `src/cargas.css`.

**Spec:** `docs/superpowers/specs/2026-12-09-calendario-redesenho-design.md`

## Global Constraints
- Reusar variáveis de `src/styles.css` e a fonte Inter; cor só para "precisa de data" (âmbar `--warn`) e "chega depois do agendado" (vermelho `--bad`); barra de progresso em `--ok`.
- Nada de "+N mais": todas as entregas do dia aparecem no painel.
- Arrastar continua: linhas agendáveis (painel e aba "A agendar") para as células; `alvoDoArraste` + `patchDelivery`.
- Cada dia é um botão com `aria-label`; foco visível. Baseline: só os 7 testes de servidor já conhecidos falham.

## Review Focus
- Dia sem entregas, mês sem nenhuma entrega, e dia selecionado de outro mês ao trocar de mês.
- Dia com 14+ entregas: painel lista todas; célula mostra o total.
- Soltar em dia de outro mês ou no mesmo dia não grava; entrega finalizada não arrasta.

### Task 1: Lógica pura (`src/cargas/calendario.ts`, `tests/cargasCalendario.test.ts`)
- `resumoDoDia(itens): { total; concluidas; aAgendar; atrasadas }` (concluídas = `entregue`/`recusado`; aAgendar = `agendavel && !agendado`; atrasadas = `atrasado`).
- `diaInicial(mes, hoje, porDia): string` — hoje se for do mês; senão o primeiro dia do mês com entregas; senão `AAAA-MM-01`.
- `rotuloDoDia(dia): string` — "Quarta, 9 de dezembro".
- Testes primeiro, ver falhar, implementar, passar, commit.

### Task 2: Tela (`CalendarioMes.tsx`, `PainelDoDia.tsx`, `CarrosCalendario.tsx`, `src/cargas.css`)
- Estrutura, textos e comportamento exatamente como em "Desenho" do spec; remover `ListaRecolhivel`, limites e selos antigos.
- Verificar com `npx tsc --noEmit`, `npm run build` e no navegador (Playwright, dados de um mês cheio): computador e celular, clicar num dia, aba "A agendar", arrastar da aba para um dia.
- Commit.

### Task 3: Fechamento
- Entrada em `ATUALIZACOES.md`; suíte completa; `graphify update .`; revisão final independente; commit.
