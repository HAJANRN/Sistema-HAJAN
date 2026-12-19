# Manuais de usuário HAJAN — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gerar dois PDFs, "Manual Administração" e "Manual Logística e Vendas", com fotos marcadas e passo a passo.

**Architecture:** Uma instância de demonstração isolada (banco vazio, dados inventados) é fotografada pelo Playwright, com os números desenhados na própria página antes da foto. Cada capítulo é um fragmento HTML; um manifesto diz quais entram em cada manual e o gerador imprime o PDF.

**Tech Stack:** Node 26, `node:test`, `playwright-core` com `channel: 'msedge'` (não baixa navegador), HTML e CSS.

**Spec:** `C:\Users\Trabalho\Desktop\sistemas_Hajan\docs\superpowers\specs\2026-12-19-manual-usuarios-design.md`

## Global Constraints

- Trabalhar em `C:\Users\Trabalho\HAJAN-git\Sistema-HAJAN-vendas-logistica` (ramo `feat/vendas-logistica`, PR #208). Não tocar no clone `Sistema-HAJAN`, que tem trabalho em andamento.
- Tudo novo fica em `docs/manuais/`. Nenhuma mudança em `src/` ou `server/`.
- Texto em português simples. Cada tela: foto marcada e passo a passo das tarefas do dia, não lista de botões.
- Nomes de telas iguais aos do menu atual (`src/App.tsx`, `MENU`): "Carne com osso", "Revisor de pedidos" etc.
- Financeiro e Anomalias não têm capítulo em nenhum manual.
- Nenhum nome de cliente, valor ou pessoa real. Nunca usar banco real com dados, `S:\`, Gmail ou Drive.
- Fotos em tamanho de computador: janela 1366×768.
- PDFs em `docs/manuais/saida/` (fora do git). Um só PR por dia: commits entram no #208 enquanto estiver aberto; `git push` só com o ok do usuário. Nunca fazer merge. Se o #208 já tiver sido mesclado, abrir ramo novo a partir de `origin/acompanhamento`.

## Review Focus

1. Variável `FRIBOI_*` herdada da máquina aponta para pasta ou conta real → o ambiente da demonstração é montado do zero (Tarefa 1).
2. Manual ensina algo que a equipe não consegue fazer (ex.: Cadastros é só leitura para Logística e Vendas, inclusive o cadastro rápido dentro de Vendas) → cada passo é executado com a conta da equipe (Tarefas 5 a 7).
3. Uma tela muda e o número marcado some sem aviso → marcação sem elemento é erro (Tarefa 3).
4. Foto de lista vazia ou de tela carregando não ensina nada → cada foto exige um seletor de "pronto" com dados (Tarefa 3).
5. Foto cortada entre duas páginas do PDF → `break-inside: avoid` e conferência página a página (Tarefa 8).

---

### Task 1: Instância de demonstração isolada

**Files:** Create `docs/manuais/{package.json,.gitignore,demo.mjs,tests/demo.test.mjs}`; copiar spec e este plano para `docs/superpowers/` do repositório.

**Interfaces:**
- Produces: `iniciarDemo(): Promise<{ url: string, dir: string, contas: Record<'administracao'|'logistica'|'vendas', {usuario: string, senha: string}>, entrar(equipe): Promise<string /* cookie */>, parar(): Promise<void> }>`

- [ ] **Step 1: Teste que falha**

```js
test('demonstração sobe isolada e cada equipe entra', async () => {
  process.env.FRIBOI_GMAIL_USUARIO = 'nao@deve.passar';
  const demo = await iniciarDemo();
  try {
    for (const equipe of ['administracao', 'logistica', 'vendas']) {
      const cookie = await demo.entrar(equipe);
      assert.equal((await fetch(demo.url + '/api/orders', { headers: { cookie } })).status, 200, equipe);
    }
    assert.ok(Object.entries(demo.ambiente).filter(([k]) => /(_DIRS?|_ROOT|_DB)$/.test(k)).every(([, v]) => v.startsWith(demo.dir)));
    assert.equal(demo.ambiente.FRIBOI_GMAIL_USUARIO, undefined);
  } finally { await demo.parar(); }
});
```
(`demo.ambiente` faz parte do retorno.)

- [ ] **Step 2:** `node --test docs/manuais/tests/demo.test.mjs` → FAIL, módulo não existe.
- [ ] **Step 3:** Implementar. Seguir o `spawn` de `tests/servidor.test.ts` (mesmas variáveis, mesma senha mestre, `FRIBOI_HOST=127.0.0.1`, sem herdar `process.env`). Banco: só a estrutura (`sqlite_master`) de `C:\Users\Trabalho\Desktop\sistemas_Hajan\data\hajan.db`, aberto com `readOnly: true`, sem copiar linha nenhuma. Contas criadas com o login `admin` por `POST /api/usuarios` (`{usuario,nome,papel,senha}`), login por `POST /api/entrada`. Antes, `npm install` e `npm run build` na raiz, porque o servidor serve `dist/`.
- [ ] **Step 4:** Rodar o teste → PASS.
- [ ] **Step 5:** Commit `docs: instância de demonstração para os manuais`.

### Task 2: Manifesto e gerador de PDF

**Files:** Create `docs/manuais/{manuais.mjs,gerar.mjs,estilo.css,tests/gerar.test.mjs}`, `docs/manuais/capitulos/`

**Interfaces:**
- Produces: `MANUAIS: Record<'adm'|'logistica', { titulo: string, arquivo: string, capitulos: string[] }>`; `montarHtml(id): string` (lê `capitulos/<cap>.html`; capítulo ausente lança erro com o nome); `node gerar.mjs [adm|logistica]` grava `saida/<arquivo>.pdf`.

- [ ] **Step 1: Teste que falha**

```js
test('cada manual tem os capítulos do desenho', () => {
  const comuns = ['entrar', 'chat', 'revisor', 'caixaria', 'carne-com-osso', 'vendas', 'historico', 'cargas', 'dashboard'];
  assert.deepEqual(MANUAIS.logistica.capitulos, comuns);
  assert.deepEqual(MANUAIS.adm.capitulos, [...comuns, 'cadastros', 'usuarios', 'registro']);
});
test('capítulo ausente é erro, não PDF incompleto', () => {
  assert.throws(() => montarHtml('adm', { pasta: 'nao-existe' }), /entrar/);
});
```

- [ ] **Step 2:** Rodar → FAIL.
- [ ] **Step 3:** Implementar. Títulos "Manual Administração" e "Manual Logística e Vendas". Capa, sumário, A4, `break-inside: avoid` nas figuras e passos; PDF por `page.pdf()` do `playwright-core` (`channel: 'msedge'`).
- [ ] **Step 4:** Rodar → PASS.
- [ ] **Step 5:** Commit.

### Task 3: Fotos marcadas e os dois capítulos de amostra

**Files:** Create `docs/manuais/{fotos.mjs,dados.mjs,fotos/entrar.mjs,fotos/cargas.mjs,capitulos/entrar.html,capitulos/cargas.html,tests/fotos.test.mjs}`

**Interfaces:**
- Consumes: `iniciarDemo()`.
- Produces: cada `fotos/<cap>.mjs` exporta `default: Array<{ nome: string, equipe: 'administracao'|'logistica'|'vendas', preparar(page): Promise<void>, pronto: string, marcar: string[], recorte?: string }>`; `marcar(page, seletores): Promise<void>` desenha 1, 2, 3… na ordem; `popularDemo(demo): Promise<void>` em `dados.mjs`; `node fotos.mjs [cap…]` grava `saida/fotos/<nome>.png`.

- [ ] **Step 1: Teste que falha**

```js
test('marcação sem elemento na tela é erro', async () => {
  await page.setContent('<button id="a">A</button>');
  await marcar(page, ['#a']);
  assert.equal(await page.locator('[data-marca]').count(), 1);
  await assert.rejects(marcar(page, ['#sumiu']), /#sumiu/);
});
```

- [ ] **Step 2:** Rodar → FAIL.
- [ ] **Step 3:** Implementar. Espera `pronto` antes de fotografar (estouro de tempo é erro). Fotos de tela recortam a área de conteúdo, sem o menu, para servirem aos dois manuais; a foto do menu em "entrar" é uma por equipe.
- [ ] **Step 4:** Rodar → PASS.
- [ ] **Step 5:** `popularDemo` com o mínimo para Cargas, via API: clientes "Mercado Exemplo A/B/C", produtos e pedidos inventados.
- [ ] **Step 6:** Escrever "entrar" (usuário e senha, trocar a senha, menu, avisos; citar que Anomalias ainda não está em uso) e "cargas", lendo os componentes atuais (`LoginScreen`, `TrocarSenha`, `Notificacoes`, `Dashboard`, `cargas/`).
- [ ] **Step 7:** Gerar a amostra e olhar cada página.
- [ ] **Step 8:** Commit.
- [ ] **Step 9: PARAR.** Enviar o PDF de amostra ao usuário e esperar a aprovação do estilo.

### Task 4: ajuste do estilo (inclui as regras das tarefas 5 a 7)

(Depois da aprovação. A Tarefa 4 é o ajuste do estilo conforme a resposta.)

Para cada capítulo: completar `popularDemo` com o que a tela precisa, criar `fotos/<cap>.mjs` e `capitulos/<cap>.html`, ler os componentes da tela em `src/screens/`, **executar cada passo na demonstração com a conta da equipe**, gerar, olhar as páginas e commitar um capítulo por vez. Tarefa que a equipe não consegue fazer não entra; se parecer defeito do sistema, anotar e avisar o usuário.

- [ ] **Tarefa 4:** Aplicar o que o usuário pedir sobre a amostra.
- [ ] **Tarefa 5 (pedidos):** `revisor`, `caixaria`, `carne-com-osso`, `historico`.
- [ ] **Tarefa 6 (dia a dia):** `vendas` (fotografar com a conta de Logística), `dashboard`, `chat`.
- [ ] **Tarefa 7 (administração):** `cadastros`, `usuarios` (inclui criar a conta de cada pessoa na equipe certa), `registro`.

### Task 8: Conferência e entrega

- [ ] `node --test docs/manuais/tests/*.test.mjs` → tudo PASS.
- [ ] `node docs/manuais/fotos.mjs && node docs/manuais/gerar.mjs` → dois PDFs.
- [ ] Olhar todas as páginas: foto cortada, texto sobrando, nome real, tela do Financeiro ou Anomalias como capítulo.
- [ ] Copiar os PDFs para `C:\Users\Trabalho\Desktop\Manuais HAJAN\`.
- [ ] Criar `docs/manuais/LEIAME.md` com os dois comandos para gerar de novo; commit; pedir o ok para o push.
- [ ] Lembrar o usuário: o manual da Logística mostra Vendas, então o #208 precisa estar no ar antes da entrega.
