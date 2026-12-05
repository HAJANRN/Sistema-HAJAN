# Nomes legíveis no caminhão — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make each stop in the Montagem PÇS truck readable (name and city) at any stop count, without breaking the drag-to-reorder interaction.

**Architecture:**
- Blocks get a readable minimum width.
- Weight now distributes only the leftover space, via `flex-grow`, instead of a `flex-basis` percentage.
- The truck body (`.mpcs-bau`) scrolls horizontally when it doesn't fit.
- The auto-scroll that already exists while dragging becomes a pure helper, reused by both axes.

**Tech Stack:** React + TypeScript (Vite), plain CSS, tests with `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-05-nomes-no-caminhao-design.md`

## Global Constraints

- Desktop is the target. On mobile (≤ 640px) only the number shows, and the page must not exceed 375px.
- The full name stays in the block's `title` and `aria-label`.
- Drag (x axis, selector `.mpcs-bau .mpcs-bloco[data-chave]`) and the left/right arrow keys keep working.
- The short name still comes from `nomesCurtos`.
- Tests use fictitious data only.

## Review Focus

- **Stop without weight (`kg == null`):** takes the minimum width, keeps the stripes and the "sem peso" title, and shows no kg line.
- **Stop with no city:** the city line is omitted. It never shows "null" or a lone "/".
- **15 or more stops:** the truck body scrolls; the cab and wheels stay put; the page itself does not get wider.
- **Dragging a block near the edge of a scrolled truck body:** the body scrolls in that direction, and the drop lands in the right position.
- **Keyboard move to an off-screen position:** the focused block is scrolled into view, since the browser does this when `focus()` runs.

---

### Task 1: Shared edge auto-scroll for drag

**Files:**
- Modify: `src/montagem/arrastarParada.ts`
- Modify: `src/screens/MontagemPcsScreen.tsx:348-381` (`iniciarArraste`)
- Test: `tests/arrastarParada.test.ts`

**Interfaces:**
- Produces: `passoDeRolagem(ponteiro: number, inicio: number, fim: number): number`. It returns `-24` when `ponteiro < inicio + 60`, `24` when `ponteiro > fim - 60`, and `0` otherwise. Export it beside `posicaoPeloPonteiro`.

- [ ] **Step 1: Write failing tests** in `tests/arrastarParada.test.ts`:
  - `passoDeRolagem(30, 0, 800) === -24`
  - `passoDeRolagem(770, 0, 800) === 24`
  - `passoDeRolagem(400, 0, 800) === 0`
  - `passoDeRolagem(160, 100, 900) === 0`, because the edge is relative to `inicio`
- [ ] **Step 2: Run** `node --test tests/arrastarParada.test.ts`. Expected: FAIL, because `passoDeRolagem` is not exported.
- [ ] **Step 3: Implement `passoDeRolagem`.** Then change `iniciarArraste`:
  - The scroll-container search checks `overflowY`/`scrollHeight` for `eixo === 'y'`, and `overflowX`/`scrollWidth` for `'x'`.
  - `seguir` calls `passoDeRolagem` for both axes, with `top/bottom` or `left/right` of the container. The window is the fallback for y only.
  - It scrolls with `scrollBy(passo, 0)` on x and `scrollBy(0, passo)` on y.
- [ ] **Step 4: Run** `npm test` and `npx tsc --noEmit -p .`. Expected: all tests pass and there are no type errors.

### Task 2: Readable blocks and scrollable truck body

**Files:**
- Modify: `src/screens/MontagemPcsScreen.tsx:813-846` (block markup and the "livre" block)
- Modify: `src/caminhao.css`

**Interfaces:**
- Consumes: the Task 1 change to `iniciarArraste`, which makes x-axis drag auto-scroll `.mpcs-bau`.

- [ ] **Step 1: Markup.** On `.mpcs-bloco-item`:
  - replace `flexBasis: \`${largura}%\`` with `flexGrow: parada.kg ? parada.kg / escala : 0`;
  - remove the now-unused `largura`.

  Inside the button, in this order:
  1. `<b>` with the number;
  2. `<span className="mpcs-bloco-nome">` with `curtos[indice]`;
  3. `<small className="mpcs-bloco-cidade">` with `[parada.cidade, parada.uf].filter(Boolean).join('/')`, rendered only when that is non-empty;
  4. the existing `<i>` with the kg.

  `.mpcs-livre` uses `flexGrow: (capacidade - total) / escala` instead of `flexBasis`.
- [ ] **Step 2: CSS** in `src/caminhao.css`.
  - **Sizing:**
    - `.mpcs-bloco-item` is `flex: 0 0 120px` (grow comes from the inline style), with `min-width: 120px`;
    - `.sem-peso` is `flex: 0 0 120px`;
    - `.mpcs-livre` gets `min-width: 64px; flex-shrink: 0`.
  - **Truck body:**
    - `.mpcs-bau` uses `overflow-x: auto; overflow-y: hidden; scroll-padding-inline: 18px;`;
    - `.mpcs-portas` becomes `position: sticky; left: 0` with `flex: none`. Choose this or keep it absolute, whichever keeps the doors visible; the doors may stay absolute if sticky misaligns.
  - **Text:**
    - `.mpcs-bloco-nome` is 12.5px, weight 700, with a 2-line clamp;
    - `.mpcs-bloco-cidade` is 11px, opacity 0.9, on 1 line with an ellipsis;
    - the kg `i` is unchanged;
    - delete the rule using `:has(.mpcs-bloco-item:nth-of-type(13))`.
  - **Mobile (≤ 640px):**
    - hide `.mpcs-bloco-nome` and `.mpcs-bloco-cidade`, which replaces the old `.mpcs-bloco span` rule;
    - `.mpcs-bloco-item` drops to `flex-basis: 44px; min-width: 44px`.
  - The final minimum (110–130px) and the font sizes are the implementer's call, after checking in the browser.
- [ ] **Step 3: Run** `npm test`, `npx tsc --noEmit -p .` and `npm run build`. Expected: all pass.
- [ ] **Step 4: Browser check** on `http://127.0.0.1:8799`. After the build, unregister the service worker and clear caches.
  - **Load with 5 stops** of very different weights, including one without weight and one without a city. Expected:
    - every name and city is readable;
    - heavier stops are wider;
    - nothing reads "null".
  - **Load with 15 or more stops.** Expected:
    - the truck body scrolls horizontally;
    - the page width does not grow.
  - **Drag a block past the visible edge.** Expected: the body auto-scrolls and the order updates on drop.
  - **Arrow keys on a block.** Expected: the order moves and focus stays on the moved block.
  - **At 375px.** Expected:
    - `document.documentElement.scrollWidth === 375`;
    - only the numbers show.
- [ ] **Step 5: Ship.** In the clone `C:\Users\Trabalho\HAJAN-git\Sistema-HAJAN`:
  - create branch `caminhao-nomes` from `origin/acompanhamento`;
  - copy the changed files, as LF and UTF-8 without BOM, together with the spec and this plan;
  - commit as `feat: nomes e cidades legiveis nos blocos do caminhao da Montagem PCS`, then push and open the PR.
  - Merging needs the user's OK.
