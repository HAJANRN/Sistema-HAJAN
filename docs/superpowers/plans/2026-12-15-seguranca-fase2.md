# Segurança Fase 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sessões guardadas no servidor (revogáveis, com inatividade) e troca obrigatória de senha fraca no login.

**Architecture:** Nova tabela `sessoes` e módulo `server/sessoes.js`; o cookie de login local passa a carregar só um id aleatório assinado (`s-<id>`). `server/acesso.js` resolve papel e conta pela sessão; `server/index.js` cria, marca (senha fraca), revoga e libera só as rotas de troca de senha enquanto a sessão estiver marcada. O front mostra a tela de troca obrigatória e botões de encerrar sessões.

**Tech Stack:** Node ESM (`node:test`, `node:sqlite`), Express, React/TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-15-seguranca-fase2-design.md` (a Fase 1, já neste branch, fornece `ipDoCliente`, `problemaDaSenha`, o bloqueio persistente e o cookie `Secure`).

## Global Constraints

- Inatividade: `FRIBOI_SESSAO_OCIOSA_HORAS` (padrão **2**); teto absoluto `ADMIN_HORAS` (padrão 12, já existe); `ultimo_uso` só é regravado se passou **60 s** desde a última gravação.
- Id de sessão: 32 bytes aleatórios em base64url (43 caracteres). Tabela `sessoes(id TEXT PRIMARY KEY, usuario_id INTEGER NULL, criada INTEGER NOT NULL, ultimo_uso INTEGER NOT NULL, trocar_senha INTEGER NOT NULL DEFAULT 0, revogada INTEGER NOT NULL DEFAULT 0)`; `usuario_id` nulo = login mestre; tempos em milissegundos.
- O cookie reaproveita o nome `COOKIE_ADMIN` (`expedicao_admin`), com conteúdo `s-<id>` e os atributos da Fase 1 (`HttpOnly; SameSite=Lax`, mais `Secure` com `PROXY_CONFIAVEL`). Cookies do formato antigo (`admin`, `u-N-M`) deixam de valer: todos entram de novo uma vez.
- Com a sessão marcada `trocar_senha`, só passam `/api/sessao`, `/api/minha-senha`, `/api/saida`, `/api/health` (e as rotas públicas de entrada); o resto responde `403 { error, codigo: 'trocar-senha' }`.
- Login por Firebase (cookie `__session`) e o cookie do link de visita (`expedicao_acesso`) não mudam. Regras de bloqueio por tentativas não mudam.
- Banco de sessões indisponível = sem acesso (`'operacao'`), sem derrubar o servidor.
- Mensagens ao usuário em português. Testes: `node --test tests/<arquivo>.test.ts`. Testes que sobem a API inteira precisam de `data/hajan.db` (gitignored): copiar `C:/Users/Trabalho/HAJAN-teste-online/hajan-escritorio-2026-12-03.db` para `data/hajan.db` antes e apagar depois; `tests/instrucaoDoPdf.test.ts` (arquivo antigo sem commit) falha e não é desta fase.

## Review Focus

- Pessoa com sessão marcada nunca fica trancada: consegue trocar a senha, continua logada e sai pelo `/api/saida` (Task 3).
- Cookie no formato antigo não vale e não gera exceção; sessão revogada em outro aparelho volta a `'operacao'` na próxima requisição (Task 2).
- Limites exatos de tempo: inatividade no limite ainda vale, um milissegundo depois não; o teto de 12 h vale mesmo com uso contínuo (Task 1).
- Conta desativada ou com senha redefinida pela administração perde as sessões na hora e as linhas ficam revogadas (Task 4).
- Banco de sessões com erro: fail closed, sem exceção para fora e sem derrubar o servidor (Task 2).

---

### Task 1: Armazém de sessões

**Files:**
- Create: `server/sessoes.js`
- Modify: `server/config.js` (`export const SESSAO_OCIOSA_HORAS = Number(process.env.FRIBOI_SESSAO_OCIOSA_HORAS ?? 2);`, junto de `ADMIN_HORAS`)
- Test: `tests/sessoes.test.ts`

**Interfaces:**
- Produces: `export function criarArmazemDeSessoes(db: DatabaseSync, opcoes?: { agora?: () => number; ociosaMs?: number; tetoMs?: number; gravaUsoACadaMs?: number }): ArmazemDeSessoes`, com `ArmazemDeSessoes = { criar(dados: { usuarioId: number | null; trocarSenha: boolean }): string; ler(id: string): { id: string; usuarioId: number | null; trocarSenha: boolean } | null; revogar(id: string): void; revogarDaConta(usuarioId: number, menosId?: string): number; revogarMestre(menosId?: string): number; limparVencidas(): number }`. Padrões: `ociosaMs = SESSAO_OCIOSA_HORAS * 3_600_000`, `tetoMs = ADMIN_HORAS * 3_600_000`, `gravaUsoACadaMs = 60_000`.

- [ ] **Step 1: Testes que falham** em `tests/sessoes.test.ts` (banco `:memory:`, relógio injetado): `criar` devolve id de 43 caracteres base64url e `ler` devolve `{ usuarioId, trocarSenha }`; id inexistente → `null`; `revogar` → `ler` dá `null`; inatividade: em `ultimo_uso + ociosaMs` ainda vale, `+ ociosaMs + 1` não; teto: com uso a cada 30 min, em `criada + tetoMs + 1` dá `null`; `ler` dentro de 60 s não regrava `ultimo_uso` (conferir direto na tabela) e depois de 60 s regrava; `revogarDaConta(7, idB)` revoga as outras sessões da conta 7 e devolve a quantidade, preservando `idB` e as de outra conta; `revogarMestre` idem para `usuario_id` nulo; `limparVencidas` apaga linhas com `criada` há mais de 7 dias (revogadas ou não) e devolve a quantidade.
- [ ] **Step 2: Rodar** `node --test tests/sessoes.test.ts` → falha (módulo ausente).
- [ ] **Step 3: Implementar** `criarArmazemDeSessoes` em `server/sessoes.js`: `CREATE TABLE IF NOT EXISTS` com o esquema das Global Constraints, instruções preparadas e parametrizadas (sem SQL montado por texto), `crypto.randomBytes(32).toString('base64url')` para o id, `ler` valida existência, `revogada`, inatividade, teto e só então atualiza `ultimo_uso` conforme o limite de 60 s.
- [ ] **Step 4: Rodar** → passa.
- [ ] **Step 5: Commit** `feat: armazém de sessões no servidor`.

### Task 2: acesso.js lê a sessão do servidor

**Files:**
- Modify: `server/acesso.js` (cookies, `papelDaConta`, `usuarioDaSessao`, `definirResolvedorUsuario`, novos exports), `server/usuarios.js` (`buscarAtivo`), `server/usuariosRoutes.js` (`contaAtiva`, novo `armazemDeSessoes`), `server/index.js` (ligar o armazém; só o necessário para o servidor continuar subindo — o resto do login é a Task 3)
- Test: reescrever os testes que usam `headerCookieAdmin`/`headerCookieUsuario`: `tests/acessoEquipes.test.ts`, `tests/acessoContainer.test.ts`, `tests/cookieSeguro.test.ts`, `tests/cookieSemSeguro.test.ts`, `tests/acessoFirebase.test.ts` (só se usar essas funções) e as chamadas em `tests/servidor.test.ts`; novo `tests/sessaoNoAcesso.test.ts`

**Interfaces:**
- Consumes: `criarArmazemDeSessoes` e `ArmazemDeSessoes` (Task 1).
- Produces em `server/acesso.js`: `export function definirArmazemDeSessoes(obter: () => ArmazemDeSessoes | null): void` (getter preguiçoso; exceção ou `null` = sem sessões); `export const headerCookieSessaoLocal = (id: string): string` (`cookie(COOKIE_ADMIN, \`s-${id}\`, ADMIN_HORAS * 3600)`); `export function sessaoDaRequisicao(req): { id: string; usuarioId: number | null; trocarSenha: boolean } | null`; `usuarioDaSessao(req)` passa a devolver `sessaoDaRequisicao(req)?.usuarioId ?? null`; `definirResolvedorUsuario(funcao: (id: number) => { id: number; papel: string } | null)` (agora só com o id); `headerCookieSair()` continua. **Saem** `headerCookieAdmin` e `headerCookieUsuario`. `buscarAtivo(db, id, sessao?)` em `server/usuarios.js`: o contador só é conferido quando `sessao` é informado (testes antigos seguem valendo). `contaAtiva(id)` em `usuariosRoutes.js` chama `buscarAtivo(bancoUsuarios(), id)`; `export const armazemDeSessoes = () => (armazem ??= criarArmazemDeSessoes(bancoUsuarios()))`.

- [ ] **Step 1: Testes que falham** em `tests/sessaoNoAcesso.test.ts` (padrão de `tests/acessoEquipes.test.ts`: env antes do `import` dinâmico, armazém em memória instalado por `definirArmazemDeSessoes(() => armazem)`): cookie de sessão do mestre → `decidir(req)` `'administracao'` e `usuarioDaSessao` `null`; sessão de conta da equipe → papel do banco agora (trocar a equipe no resolvedor muda o papel) e `usuarioDaSessao` = id; sessão revogada → `'operacao'`; conta que o resolvedor devolve `null` (desativada) → `'operacao'`; **cookie no formato antigo** (`expedicao_admin=admin.<expira>.<assinatura>` e `u-7-1`, montados com a mesma assinatura) → `'operacao'` sem lançar; cookie adulterado → `'operacao'`; **armazém que lança exceção** (ou getter que devolve `null`) → `'operacao'` e nada lançado; sem armazém instalado → `'operacao'`.
- [ ] **Step 2: Rodar** → falha.
- [ ] **Step 3: Implementar** o que está em Interfaces: `sessaoDaRequisicao` extrai o id do cookie com `lerCookie` e a regex `^s-([A-Za-z0-9_-]{43})$`, chama o armazém dentro de `try/catch` (erro → `null`, log só da mensagem); `papelDaConta` usa a sessão (`usuarioId === null` → `'administracao'`; senão o resolvedor + `ehEquipe`). Em `index.js` instalar `definirArmazemDeSessoes(armazemDeSessoes)` ao lado de `definirResolvedorUsuario(contaAtiva)` e trocar, nos pontos de login/troca de senha existentes, as chamadas removidas por um placeholder que o compilador aceite só até a Task 3 (se for inviável, a Task 3 absorve essas linhas — registrar em `concerns`).
- [ ] **Step 4: Atualizar os testes antigos** listados em Files para criar a sessão pelo armazém em memória e usar `headerCookieSessaoLocal(id)` (mesmas afirmações de antes: `HttpOnly`, `Secure` só com `PROXY_CONFIAVEL`, papéis, desativação, adulteração).
- [ ] **Step 5: Rodar** `node --test tests/sessaoNoAcesso.test.ts tests/acessoEquipes.test.ts tests/acessoContainer.test.ts tests/cookieSeguro.test.ts tests/cookieSemSeguro.test.ts tests/acessoFirebase.test.ts tests/usuarios.test.ts tests/sessoes.test.ts` → passa.
- [ ] **Step 6: Commit** `feat: o acesso passa a ler a sessão guardada no servidor`.

### Task 3: Login, saída, troca de senha e troca obrigatória

**Files:**
- Modify: `server/index.js` (`/api/entrada`, `/api/saida`, `/api/minha-senha`, `/api/sessao`, o portão `app.use('/api', …)` e a subida do servidor)
- Test: `tests/trocaObrigatoria.test.ts`; ajustar `tests/servidor.test.ts` para o novo login

**Interfaces:**
- Consumes: `armazemDeSessoes()`, `sessaoDaRequisicao`, `headerCookieSessaoLocal`, `headerCookieSair`, `problemaDaSenha(senha, usuario)`.
- Produces: `POST /api/entrada` → `{ role, trocarSenha }`; `GET /api/sessao` ganha `trocarSenha: boolean`; `POST /api/saida` revoga a sessão atual antes de limpar o cookie; `POST /api/minha-senha` revoga as demais sessões da conta (ou do mestre) e responde com um cookie de sessão **nova sem marca**; portão: sessão marcada fora das rotas liberadas → `403 { error: 'troque a senha para continuar', codigo: 'trocar-senha' }`. Na subida do servidor, `armazemDeSessoes().limparVencidas()` dentro do mesmo `try/catch` do armazém de tentativas.

- [ ] **Step 1: Testes que falham** em `tests/trocaObrigatoria.test.ts` (sobem a API pelo `montarApi` de `tests/helpers.ts`, com usuário de equipe criado por `criarUsuario` direto no banco copiado, em duas contas: uma com senha antiga fraca inserida por hash direto — ex.: `abc123` — e outra forte): login da conta fraca responde `trocarSenha: true` e `GET /api/sessao` também; com essa sessão, `GET /api/orders` (ou outra rota protegida) → 403 com `codigo: 'trocar-senha'`, enquanto `/api/sessao` e `/api/saida` respondem 200; `POST /api/minha-senha` com senha atual correta e nova forte → 200, o cookie novo dá `trocarSenha: false` e as rotas protegidas abrem; o cookie antigo (revogado) → `401`; login da conta forte → `trocarSenha: false`; **sair** revoga: o mesmo cookie depois do `/api/saida` → 401; login mestre com senha fraca é marcado, e trocar pela `/api/minha-senha` libera; senha atual errada na troca não libera nem revoga nada.
- [ ] **Step 2: Rodar** → falha.
- [ ] **Step 3: Implementar** os fluxos acima em `server/index.js`: a marca vem de `problemaDaSenha(req.body.senha, usuario) !== null` avaliada só depois de a credencial ser aceita; o portão consulta `sessaoDaRequisicao(req)?.trocarSenha` e usa a lista de rotas liberadas das Global Constraints; `/api/sessao` e as rotas públicas continuam fora do portão de autenticação como hoje.
- [ ] **Step 4: Rodar** `node --test tests/trocaObrigatoria.test.ts tests/servidor.test.ts tests/acessoEquipes.test.ts` (com a cópia do banco) → passa.
- [ ] **Step 5: Commit** `feat: troca obrigatória de senha fraca e saída que revoga a sessão`.

### Task 4: Encerrar sessões e revogar nas ações da conta

**Files:**
- Modify: `server/index.js` (nova rota), `server/usuariosRoutes.js` (nova rota e ganchos no `PATCH`), `server/equipes.js` (deixar `/api/sessoes` aberto às quatro equipes)
- Test: `tests/encerrarSessoes.test.ts`; acrescentar caso em `tests/equipes.test.ts`

**Interfaces:**
- Consumes: `armazemDeSessoes()`, `sessaoDaRequisicao`.
- Produces: `POST /api/sessoes/encerrar-outras` (qualquer equipe logada) → `{ encerradas: number }`, revogando as demais sessões da própria conta (ou do mestre) e mantendo a atual; `POST /api/usuarios/:id/encerrar-sessoes` (administração e TI) → `{ encerradas: number }`; o `PATCH /api/usuarios/:id` revoga todas as sessões da conta quando o corpo traz `ativo: false` ou `senha` (redefinição pela administração; a troca da própria senha não passa por aqui).

- [ ] **Step 1: Testes que falham** em `tests/encerrarSessoes.test.ts` (API completa): duas sessões da mesma conta; `encerrar-outras` na primeira devolve `{ encerradas: 1 }` e a segunda cai para 401 enquanto a primeira segue válida; sessões de outra conta intactas; administração encerra as sessões de uma conta e o dono perde o acesso; desativar a conta pelo `PATCH` derruba a sessão na hora e deixa a linha revogada; redefinir a senha pela administração derruba as sessões; equipe sem permissão (vendas) não chega em `/api/usuarios/:id/encerrar-sessoes`; `tests/equipes.test.ts` afirma que as quatro equipes acessam `POST /api/sessoes/encerrar-outras`.
- [ ] **Step 2: Rodar** → falha.
- [ ] **Step 3: Implementar** as rotas e os ganchos; respostas de erro no padrão de `responder()` de `usuariosRoutes.js`.
- [ ] **Step 4: Rodar** `node --test tests/encerrarSessoes.test.ts tests/equipes.test.ts tests/trocaObrigatoria.test.ts` (com a cópia do banco) → passa.
- [ ] **Step 5: Commit** `feat: encerrar sessões da própria conta e pela administração`.

### Task 5: Front — troca obrigatória e botões de sessão

**Files:**
- Modify: `src/api.ts` (`session` ganha `trocarSenha?: boolean`; novos `encerrarOutrasSessoes()` e `encerrarSessoesDe(id: number)`), `src/App.tsx` (estado `trocarSenha`, botão "Sair dos outros aparelhos"), `src/screens/TrocarSenha.tsx` (propriedade `obrigatoria?: boolean`), `src/screens/UsuariosScreen.tsx` (botão "Encerrar sessões" por conta)

**Interfaces:**
- Consumes: respostas das Tasks 3 e 4; `DICA_SENHA`/`SENHA_MIN` de `src/senha.ts`.

- [ ] **Step 1: Implementar** — `verificarSessao` guarda `trocarSenha` do `/api/sessao`; com `autenticada && trocarSenha`, o `App` mostra só `<TrocarSenha obrigatoria onFechar={verificarSessao} />` (sem menu nem telas); no modo `obrigatoria` o modal não fecha ao clicar fora, não tem "Fechar", mostra "Sua senha é fraca. Crie uma nova para continuar." e mantém um botão "Sair"; ao salvar, chama `onFechar`. "Sair dos outros aparelhos" fica junto do "Sair" no menu e mostra quantas sessões foram encerradas; "Encerrar sessões" em cada linha da tela de usuários usa o mesmo padrão de mensagem das demais ações da tela.
- [ ] **Step 2: Verificar** `npx tsc --noEmit -p .` sem erro e `npx vite build` compila; `node --test tests/senhaFront.test.ts` segue passando.
- [ ] **Step 3: Commit** `feat: tela de troca obrigatória e botões de encerrar sessões`.

### Task 6: Verificação ponta a ponta e entrega

**Files:**
- Modify: `ATUALIZACOES.md` (entrada no formato das anteriores, em português simples: sessões que expiram por inatividade, "sair dos outros aparelhos", senha fraca precisa ser trocada no próximo login, todos entram de novo uma vez)

- [ ] **Step 1: Suíte.** Com `data/hajan.db` copiado: `node --test tests/*.test.ts` → só falha `tests/instrucaoDoPdf.test.ts`; `npx tsc --noEmit -p .` e `npx vite build` sem erro; apagar `data/hajan.db`.
- [ ] **Step 2: Fumaça local** (porta 8790, cópia do banco em pasta temporária, senha mestre descartável; nunca a 8787 nem o banco real): login com senha fraca marcada → só `/api/sessao`, `/api/minha-senha`, `/api/saida` abrem e a troca libera; cookie antigo de antes do deploy → 401; "sair dos outros aparelhos" derruba a outra sessão; administração encerra as sessões de uma conta; inatividade (variável `FRIBOI_SESSAO_OCIOSA_HORAS` reduzida a uma fração de hora, p.ex. `0.002`) derruba a sessão parada; reiniciar o servidor mantém a sessão válida (está no banco).
- [ ] **Step 3: Navegador.** Abrir a tela com a conta de senha fraca e confirmar que só aparece a troca obrigatória, que depois da troca o sistema abre e que "Sair dos outros aparelhos" e "Encerrar sessões" funcionam (ferramenta do navegador disponível; se falhar duas vezes, registrar e seguir).
- [ ] **Step 4: Documentar e entregar.** Commit `docs: segurança fase 2 nas atualizações`; subir o branch `feat/seguranca-fase2` e abrir o PR com **base `feat/seguranca-fase1`** (empilhado sobre o #144) descrevendo: todos entram de novo uma vez no deploy; recuperação de trancamento = `DELETE FROM sessoes;` e `DELETE FROM tentativas_login;` no banco; variável `FRIBOI_SESSAO_OCIOSA_HORAS`.
