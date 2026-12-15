# Segurança — Fase 1 (desenho curto)

## Intenção
O usuário pediu "tudo sobre segurança", em fases por risco (opção 1 aprovada). Gatilho: o Registro
de atividade mostrou rajadas de acessos sem login (401) vindas de `100.64.0.x`, a rede interna do
Railway. Esses IPs são do proxy, não do visitante, então o registro não identifica ninguém e o
bloqueio por IP não protege de verdade. A Fase 1 conserta o que é rápido e de maior efeito.

## Objetivos
1. **IP real** do visitante no registro e nos bloqueios de login (hoje: o do proxy).
2. **Cookies `Secure`** quando o servidor está atrás de HTTPS (nuvem).
3. **Cabeçalhos de segurança**: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`,
   `Permissions-Policy`, `Strict-Transport-Security` (só na nuvem) e uma CSP em modo só-relatório.
4. **Bloqueio de senha que sobrevive a reinício** (hoje fica na memória e zera no deploy).
5. **Senha mais forte** (pedido do usuário em 2026-12-15): mínimo de 10 caracteres (hoje 6 nas contas
   e 4 na senha do escritório), sem senhas comuns, diferente do nome de usuário; frases longas valem.
   Vale para criar conta, redefinir, trocar a própria senha e a senha do escritório. Senhas já
   existentes continuam funcionando (troca obrigatória fica para a Fase 2).

## Não objetivos
Expiração/encerramento de sessões e troca obrigatória das senhas antigas (Fase 2); container sem root, `xlsx`, dependências
e revisão de SQL (Fase 3); alertas e backup (Fase 4); 2FA; CSP em modo obrigatório.

## Antiobjetivos
Qualquer mudança que derrube o login no escritório (HTTP na rede local) ou na nuvem; travar
funcionários por engano porque todos "parecem" ter o mesmo IP.

## Abordagens consideradas
- **A (escolhida): ligar a confiança no proxy por variável de ambiente** (`FRIBOI_PROXY_CONFIAVEL=1`,
  posta no Dockerfile como já é a `FRIBOI_TUNEL_TAILSCALE=off`). Escritório continua igual; nuvem
  ganha IP real, `Secure` e HSTS. Reversível desligando a variável.
- B: confiar sempre no `X-Forwarded-For`. Mais simples, mas na rede local qualquer um poderia
  forjar o IP e escapar do bloqueio.
- C: detectar HTTPS pelo cabeçalho `X-Forwarded-Proto` por requisição. Mais flexível, porém o
  cookie é montado sem acesso à requisição; exigiria refatorar `acesso.js` sem ganho real.

## Desenho
- `server/index.js`: com a variável ligada, `app.set('trust proxy', 1)`; os quatro usos de
  `req.socket.remoteAddress` (login, troca de senha, login Firebase, registro) passam a `req.ip`.
  A regra do túnel Tailscale continua olhando o endereço do socket (não muda).
- `server/acesso.js`: `cookie()` acrescenta `; Secure` quando a variável está ligada.
- Novo middleware de cabeçalhos antes de tudo; HSTS e `Secure` só com a variável ligada.
  CSP só com `Content-Security-Policy-Report-Only`, para medir antes de obrigar.
- Bloqueio: tabela `tentativas_login(chave, faltas, janela)` no SQLite; mesma regra de hoje
  (5 faltas por pessoa, 30 por IP, janela de 15 min), só que persistida.
- O link de visita (`/api/visita?token=`) só vale com a regra Tailscale ligada, que na nuvem está
  desligada; fica fora da Fase 1 (remoção do caminho morto na Fase 3).

## Verificação
Testes novos: bloqueio persiste entre "reinícios" (reabrir o banco); cookie ganha `Secure` só com a
variável; cabeçalhos presentes; IP vem do cabeçalho só com a variável ligada. Depois do deploy,
conferir no Registro que o IP deixou de ser `100.64.0.x` e que o login continua funcionando.

## Calls minhas (a conferir)
- `trust proxy` = 1 salto (um proxy do Railway); confirmo com uma requisição real depois do deploy.
- CSP só como relatório nesta fase.
- Esta fase vai em branch e PR próprios, separados do pop-up (#142), por ter risco diferente.
