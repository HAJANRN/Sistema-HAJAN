# Segurança Fase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** IP real do visitante, cookies `Secure`, cabeçalhos de segurança, bloqueio de login persistente e senhas mais fortes, sem quebrar o login no escritório nem na nuvem.

**Architecture:** Tudo atrás de uma variável de ambiente (`FRIBOI_PROXY_CONFIAVEL=1`, ligada no Dockerfile) para IP real, `Secure` e HSTS; escritório (HTTP local) fica como está. Módulos novos e pequenos (`politicaSenha`, `cabecalhos`, `tentativasLogin`) ligados em `server/index.js` e `server/acesso.js`.

**Tech Stack:** Node (ESM, `node:test`, `node:sqlite`), Express, React/TypeScript no front.

**Spec:** `docs/superpowers/specs/2026-12-15-seguranca-fase1-design.md`

## Global Constraints

- Variável: `FRIBOI_PROXY_CONFIAVEL=1` (só `'1'` liga); `trust proxy` = 1 salto.
- Bloqueio de login: 5 faltas por pessoa (`MAX_FALTAS`), 30 por IP (`MAX_FALTAS_IP`), janela de 15 min (mesma regra de hoje).
- Senha: mínimo 10 caracteres, máximo 128; senhas antigas continuam válidas.
- A regra do túnel Tailscale (`noTunel`) continua lendo o endereço do **socket**, nunca o IP do cabeçalho.
- CSP só em `Content-Security-Policy-Report-Only` nesta fase. HSTS e `Secure` só com a variável ligada.
- Mensagens de senha começam com "a senha precisa" (o `index.js` usa `/senha precisa/` para responder 400).
- Testes: `node --test tests/<arquivo>.test.ts`. Os testes que sobem a API inteira (`montarApi`) exigem `data/hajan.db`, que este clone não tem; os 18 testes que falham por isso já falhavam antes e não são desta fase.

## Review Focus

- Senha antiga e fraca (ex.: `abc123`) continua entrando; só senha **nova** passa pela política (Task 1).
- Frase longa com espaços e acentos, como `minha casa fica na rua dos ipês`, é aceita; 129 caracteres é recusada (Task 1).
- Duas pessoas no mesmo IP: erro de senha de uma não trava a outra (Task 4).
- Banco de tentativas com erro não derruba o login: cai na memória e continua contando (Task 4).
- Sem `FRIBOI_PROXY_CONFIAVEL`, cookie sai sem `Secure` (login por HTTP no escritório) e `X-Forwarded-For` forjado é ignorado (Tasks 3 e 6).

---

### Task 1: Política de senha forte

**Files:**
- Create: `server/politicaSenha.js`
- Modify: `server/usuarios.js` (`SENHA_MIN`, `hashSenha`, `criarUsuario`, `atualizarUsuario`), `server/acesso.js` (`definirSenha`)
- Test: `tests/politicaSenha.test.ts`; ajustar senhas fracas de fixture em `tests/usuarios.test.ts` e nos demais testes que as usem (`grep -rn "senha" tests`)

**Interfaces:**
- Produces: `export const SENHA_MIN = 10`; `export function problemaDaSenha(senha: unknown, usuario?: string): string | null` (mensagem em português ou `null` se serve).

- [ ] **Step 1: Escrever os testes que falham** em `tests/politicaSenha.test.ts`, com estes casos (`problemaDaSenha(...)`):
  - `'curta1A'` → mensagem contendo `10 caracteres`.
  - `'1234567890'` e `'aaaaaaaaaa'` → mensagem (um tipo só de caractere).
  - `'senha12345'` e `'hajan12345'` → mensagem contendo `comum` (lista de comuns normalizada em minúsculas).
  - `'maria.vendas1'` com usuário `'maria.vendas'` → mensagem contendo `nome de usuário`.
  - `'aaaaaaaaaaaaaaaaaaaa'` (20 iguais) → mensagem contendo `variados`.
  - `'minha casa fica na rua dos ipês'` → `null`; `'Cavalo-Azul-77'` → `null`.
  - 129 caracteres válidos → mensagem contendo `128`.
  - `undefined` → mensagem contendo `10 caracteres`.
  - Em `tests/usuarios.test.ts`: conta criada com hash antigo de `'abc123'` (inserir direto na tabela com `scryptSync`) ainda entra por `autenticarUsuario`; `criarUsuario` com `'abc123'` falha com `/senha/`.
- [ ] **Step 2: Rodar `node --test tests/politicaSenha.test.ts`** → deve falhar (módulo não existe).
- [ ] **Step 3: Implementar `problemaDaSenha` em `server/politicaSenha.js`.** Ordem das regras: tamanho (10 a 128) → variedade (menos de 4 caracteres distintos) → tipos (precisa de 2 classes entre minúscula/maiúscula/número/outro, **ou** 16+ caracteres) → comum → contém o usuário (só se `usuario` tem 3+ caracteres, sem diferenciar caixa). Todas as mensagens começam com "a senha precisa". A lista de comuns fica em `const COMUNS` no mesmo arquivo (cerca de 30 itens: `senha12345`, `1234567890`, `qwerty12345`, `password123`, `hajan12345`, `friboi12345`, `mudar12345` e afins).
- [ ] **Step 4: Ligar a política.** Em `server/usuarios.js`: importar `SENHA_MIN`/`problemaDaSenha`, remover o `SENHA_MIN = 6` local, e `hashSenha(senha, usuario)` lança `erro400(problema)`; `criarUsuario` passa o usuário já normalizado, `atualizarUsuario` passa `atual.usuario`. Em `server/acesso.js`: `definirSenha(nova)` troca a checagem de 4 caracteres por `problemaDaSenha(nova, USUARIO_AMBIENTE)` (importar `USUARIO_AMBIENTE` de `config.js`).
- [ ] **Step 5: Atualizar fixtures fracas** nos testes existentes (ex.: `senha123` → `Senha-Forte-123`) e rodar `node --test tests/politicaSenha.test.ts tests/usuarios.test.ts tests/usuario.test.ts tests/acessoEquipes.test.ts tests/acessoContainer.test.ts tests/acessoFirebase.test.ts` → todos passam.
- [ ] **Step 6: Commit** `feat: senha mais forte (mínimo 10, sem senhas comuns)`.

### Task 2: Tela de senha acompanha a política

**Files:**
- Create: `src/senha.ts`
- Modify: `src/screens/TrocarSenha.tsx` (dois `minLength={6}` e a dica), `src/screens/UsuariosScreen.tsx` (campo de nova conta e o `window.prompt` "mínimo 6 caracteres"), `src/screens/LoginScreen.tsx` e qualquer outro `minLength`/texto de mínimo de senha (`grep -rn "minLength\|mínimo" src/screens`)
- Test: `tests/senhaFront.test.ts`

**Interfaces:**
- Consumes: `SENHA_MIN` de `server/politicaSenha.js`.
- Produces: `export const SENHA_MIN = 10`; `export const DICA_SENHA: string` (ex.: "Mínimo de 10 caracteres, misturando letras e números — ou uma frase longa.").

- [ ] **Step 1: Teste de consistência** em `tests/senhaFront.test.ts`: `SENHA_MIN` de `src/senha.ts` é igual ao de `server/politicaSenha.js`; `DICA_SENHA` contém o número. Rodar → falha.
- [ ] **Step 2: Criar `src/senha.ts`** e usar `SENHA_MIN`/`DICA_SENHA` em todas as telas acima (atributo `minLength`, texto do prompt e uma linha de dica sob "Nova senha").
- [ ] **Step 3:** `node --test tests/senhaFront.test.ts` passa; `npx tsc --noEmit -p .` sem erro; `npx vite build` compila.
- [ ] **Step 4: Commit** `feat: telas de senha mostram a nova regra`.

### Task 3: Confiança no proxy, IP real e cookie `Secure`

**Files:**
- Modify: `server/config.js` (`export const PROXY_CONFIAVEL = process.env.FRIBOI_PROXY_CONFIAVEL === '1';`), `server/acesso.js` (`cookie()`, `headerCookieSair`, nova `ipDoCliente`), `server/index.js` (logo após `const app = express();`; usos em ~linhas 257, 279, 359), `server/registroRoutes.js:66`, `Dockerfile` (`ENV FRIBOI_PROXY_CONFIAVEL=1`)
- Test: `tests/cookieSeguro.test.ts` (variável ligada), `tests/cookieSemSeguro.test.ts` (desligada), `tests/ipDoCliente.test.ts`

**Interfaces:**
- Produces: `export function ipDoCliente(req: { ip?: string; socket?: { remoteAddress?: string } }): string` em `server/acesso.js` — `req.ip`, senão `req.socket?.remoteAddress`, senão `'desconhecido'`.

- [ ] **Step 1: Testes que falham.** `cookieSeguro.test.ts`: define `process.env.FRIBOI_PROXY_CONFIAVEL = '1'` e `FRIBOI_TOKEN_VISITA` **antes** do `await import('../server/acesso.js')` (padrão de `acessoContainer.test.ts`); afirma que `headerCookieAdmin()`, `headerCookieUsuario(1, 1)`, `headerCookieSessao('vendas')` e `headerCookieSair()` contêm `; Secure` e `HttpOnly`. `cookieSemSeguro.test.ts`: sem a variável, nenhum contém `Secure`. `ipDoCliente.test.ts`: `{ ip: '203.0.113.9', socket: { remoteAddress: '100.64.0.7' } }` → `'203.0.113.9'`; sem `ip` → o do socket; sem nada → `'desconhecido'`.
- [ ] **Step 2: Rodar os três** → falham.
- [ ] **Step 3: Implementar** `PROXY_CONFIAVEL`, o `; Secure` condicional em `cookie()` e no cookie de saída, e `ipDoCliente`. Em `index.js`: `if (PROXY_CONFIAVEL) app.set('trust proxy', 1);` e `app.disable('x-powered-by');`; trocar os quatro `req.socket.remoteAddress ?? 'desconhecido'` / `req.socket?.remoteAddress` por `ipDoCliente(req)`. `noTunel` em `decidir` **não muda**.
- [ ] **Step 4: Rodar os três testes** → passam; rodar também `node --test tests/acessoContainer.test.ts tests/acessoEquipes.test.ts` → continuam passando.
- [ ] **Step 5: Commit** `feat: IP real e cookie Secure atrás do proxy da nuvem`.

### Task 4: Bloqueio de login que sobrevive a reinício

**Files:**
- Create: `server/tentativasLogin.js`
- Modify: `server/acesso.js` (trecho `MAX_FALTAS`…`limparFaltas`), `server/index.js` (ligar o armazenamento após abrir o banco)
- Test: `tests/tentativasLogin.test.ts`

**Interfaces:**
- Produces em `server/tentativasLogin.js`: `export function criarArmazemEmMemoria(opcoes?: { janelaMs?: number; agora?: () => number }): Armazem` e `export function criarArmazemNoBanco(db: DatabaseSync, opcoes?: { janelaMs?: number; agora?: () => number }): Armazem`, onde `Armazem = { faltas(chave: string): number; registrar(chave: string): void; limpar(chave: string): void }`. Tabela `tentativas_login(chave TEXT PRIMARY KEY, faltas INTEGER NOT NULL, janela INTEGER NOT NULL)`.
- Produces em `server/acesso.js`: `export function usarArmazemDeTentativas(armazem: Armazem): void`; `bloqueado`, `registrarFalta`, `limparFaltas`, `chaveDeLogin`, `MAX_FALTAS_IP` mantêm assinatura e comportamento.

- [ ] **Step 1: Testes que falham** em `tests/tentativasLogin.test.ts`, para os dois armazéns: `registrar` 5 vezes → `faltas` é 5; passada a janela (relógio injetado, +15 min e 1 ms) → `faltas` é 0 e um novo `registrar` recomeça em 1; `limpar` zera; chaves diferentes (`'1.2.3.4|ana'` e `'1.2.3.4|beto'`) não se misturam. Só no banco: arquivo temporário, 5 faltas, fechar e reabrir com `criarArmazemNoBanco` → `faltas` continua 5. Na integração com `acesso.js`: depois de `usarArmazemDeTentativas` com um armazém cujo `registrar` lança erro, `registrarFalta('x')` não lança e `bloqueado('x', 2)` vira `true` após duas faltas (reserva em memória).
- [ ] **Step 2: Rodar** → falham.
- [ ] **Step 3: Implementar** os dois armazéns (poda de linhas vencidas dentro de `registrar`) e, em `acesso.js`, trocar o `Map` por um armazém em memória padrão; `usarArmazemDeTentativas` envolve o armazém dado num wrapper que, em exceção, registra `console.error` e usa o armazém em memória de reserva.
- [ ] **Step 4:** Em `index.js`, logo depois de `bancoUsuarios()` estar disponível, `usarArmazemDeTentativas(criarArmazemNoBanco(bancoUsuarios()))`.
- [ ] **Step 5: Rodar** `node --test tests/tentativasLogin.test.ts tests/acessoEquipes.test.ts tests/usuario.test.ts` → passam.
- [ ] **Step 6: Commit** `feat: bloqueio de tentativas de login persiste entre reinícios`.

### Task 5: Cabeçalhos de segurança

**Files:**
- Create: `server/cabecalhos.js`
- Modify: `server/index.js` (registrar antes de `app.use(express.json(...))`, ~linha 172)
- Test: `tests/cabecalhos.test.ts`

**Interfaces:**
- Produces: `export function cabecalhosDeSeguranca(opcoes: { nuvem: boolean }): (req, res, next) => void`; `export const CSP_RELATORIO: string`.

- [ ] **Step 1: Teste que falha:** com `res` falso que guarda `setHeader`, `cabecalhosDeSeguranca({ nuvem: false })` define `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (câmera, microfone, geolocalização e pagamento vazios) e `Content-Security-Policy-Report-Only` igual a `CSP_RELATORIO`, **sem** `Strict-Transport-Security`; com `{ nuvem: true }` define também `Strict-Transport-Security: max-age=15552000; includeSubDomains`. Chama `next()` nos dois casos. `CSP_RELATORIO` contém `default-src 'self'` e `frame-ancestors 'none'`.
- [ ] **Step 2: Rodar** → falha.
- [ ] **Step 3: Implementar** o middleware. CSP: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`. Registrar em `index.js` com `{ nuvem: PROXY_CONFIAVEL }`.
- [ ] **Step 4: Rodar** `node --test tests/cabecalhos.test.ts` → passa.
- [ ] **Step 5: Commit** `feat: cabeçalhos de segurança (CSP só em modo relatório)`.

### Task 6: Verificação ponta a ponta e entrega

**Files:**
- Modify: `ATUALIZACOES.md` (entrada no formato das anteriores)

- [ ] **Step 1: Suíte e build.** `node --test tests/*.test.ts` → as únicas falhas são as que já existiam por falta de `data/hajan.db`; `npx tsc --noEmit -p .` e `npx vite build` sem erro.
- [ ] **Step 2: Fumaça local** com a instância de teste (`C:\Users\Trabalho\HAJAN-teste-online`, cópia do banco, porta 8790 — nunca o servidor antigo da 8787): subir com `FRIBOI_PROXY_CONFIAVEL=1`; `curl -i -H "X-Forwarded-For: 203.0.113.9" http://localhost:8790/api/sessao` mostra `X-Frame-Options`, `Strict-Transport-Security`, `Content-Security-Policy-Report-Only` e **não** mostra `X-Powered-By`; seis logins errados na mesma pessoa → o sexto responde 429; reiniciar o servidor → continua 429; o Registro mostra `203.0.113.9`. Repetir sem a variável: `X-Forwarded-For` forjado é ignorado (o Registro mostra o IP do socket) e o cookie sai sem `Secure`.
- [ ] **Step 3: CSP.** Abrir o app nessa instância no navegador, navegar pelas telas principais e ler o console: anotar violações de CSP (não bloqueiam; vão para a Fase 2).
- [ ] **Step 4: Documentar e commitar** (`docs: segurança fase 1 nas atualizações`), subir o branch `feat/seguranca-fase1` e abrir o PR para `acompanhamento` com o resultado da fumaça. Após o deploy no Railway, conferir no Registro que o IP deixou de ser `100.64.0.x` e que o login funciona (ajustar o número de saltos do `trust proxy` se o IP vier errado). **Teste de falsificação (revisão de segurança):** mandar uma requisição pela URL pública do Railway com `X-Forwarded-For: 203.0.113.9` forjado e conferir que o Registro grava o IP real de quem pediu, não o forjado; se o forjado aparecer, desligar `FRIBOI_PROXY_CONFIAVEL` e ajustar os saltos antes de manter no ar.
