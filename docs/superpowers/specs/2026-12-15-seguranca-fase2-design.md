# Segurança — Fase 2 (desenho curto): sessões e troca obrigatória de senha

## Intenção
Fase 2 do pedido "tudo sobre segurança". Hoje a sessão é um cookie assinado que vale 12 h fixas e
não pode ser revogado pelo servidor (sair só apaga o cookie do navegador; o login mestre não tem
como ser derrubado). E senhas antigas fracas (4 a 6 caracteres) continuam valendo. O usuário
deixou as decisões de execução comigo ("pode decidir").

## Objetivos
1. **Sessões no servidor**: cada login cria uma linha em `sessoes`; o cookie leva só um id
   aleatório assinado. Vale revogar (sair, trocar senha, desativar conta, "sair de todos").
2. **Desconexão por inatividade**: 2 h sem uso (`FRIBOI_SESSAO_OCIOSA_HORAS`, padrão 2), mantendo o
   teto de 12 h (`ADMIN_HORAS`).
3. **Troca obrigatória (bloqueio na hora, decisão minha)**: no login correto, a senha digitada passa
   por `problemaDaSenha`; se for fraca, a sessão nasce marcada `trocar_senha` e só alcança
   `/api/sessao`, `/api/minha-senha` e `/api/saida` até a pessoa trocar. Vale para contas da equipe
   e para o login mestre. A marca vem da senha digitada, então não há coluna nova em `usuarios`.
4. **Sair dos outros aparelhos / encerrar sessões**: botão para a própria pessoa e, para a
   administração, "encerrar sessões" por conta (UsuariosScreen).

## Não objetivos
2FA; lista de sessões ativas na tela (Fase 4); mexer no login por Firebase (outro cookie) nem no
cookie do link de visita; migrar sessões antigas.

## Antiobjetivos
Trancar a equipe fora por erro (a troca de senha tem de funcionar sempre, também com a sessão
marcada); derrubar sessões sem querer a cada requisição ou reinício; gravar no banco a cada clique.

## Abordagens
- **A. Contador no cookie (stateless):** estender o `sessao` já existente e deslizar a validade
  reemitindo o cookie. Pouco código, mas "sair" continua sem revogar o cookie copiado e o login
  mestre segue sem revogação.
- **B. Sessões no banco (escolhida):** revogação real, inatividade exata, mestre incluído,
  base para a lista de sessões da Fase 4. Custa uma tabela e uma consulta por requisição (SQLite
  local, indexada pelo id; `ultimo_uso` só é regravado a cada 60 s).
- **C. JWT:** sem vantagem sobre B aqui e piora a revogação.

## Desenho
- Tabela `sessoes(id TEXT PRIMARY KEY, usuario_id INTEGER NULL, criada INTEGER, ultimo_uso INTEGER,
  trocar_senha INTEGER, revogada INTEGER DEFAULT 0)`; `usuario_id` nulo = login mestre. Id = 32
  bytes aleatórios em base64url. Módulo novo `server/sessoes.js` com `criarSessao`, `lerSessao`
  (valida revogada, inatividade, teto de 12 h, conta ativa; atualiza `ultimo_uso` no máximo a cada
  60 s), `revogarSessao`, `revogarDaConta(usuarioId, { menosEsta })`, `revogarMestre({ menosEsta })`,
  `limparVencidas` (apaga linhas com mais de 7 dias, na subida).
- `server/acesso.js`: o cookie de sessão local passa a ser `s-<id>` assinado (mesmos
  `HttpOnly; SameSite=Lax; Secure` da Fase 1); `papelDaConta`/`usuarioDaSessao` leem a sessão no
  banco. Cookies do formato antigo deixam de valer: **todos entram de novo uma vez após o deploy**.
- `server/index.js`: `/api/entrada` cria a sessão (marcando `trocar_senha` conforme a política);
  `/api/saida` revoga a sessão atual; `/api/minha-senha` revoga as outras sessões da conta e
  emite uma sessão nova sem marca; `/api/sessao` devolve `trocarSenha`; novos
  `POST /api/sessoes/encerrar-outras` (a própria) e `POST /api/usuarios/:id/encerrar-sessoes`
  (administração e TI). Desativar conta ou redefinir a senha pela administração revoga as sessões
  da conta. Um middleware depois do login responde `403 { codigo: 'trocar-senha' }` às demais
  rotas enquanto a sessão estiver marcada.
- Front: `App.tsx` mostra `TrocarSenha` em modo obrigatório (sem fechar, sem a opção de ver o
  sistema) quando `trocarSenha`; qualquer resposta `codigo: 'trocar-senha'` leva à mesma tela;
  botão "Sair dos outros aparelhos" junto de "Sair"; "Encerrar sessões" por conta na tela de
  usuários.

## Verificação
Testes: sessão revogada para de valer; inatividade de 2 h e teto de 12 h (relógio injetado);
`ultimo_uso` não é regravado em menos de 60 s; senha fraca marca a sessão e a marca bloqueia as
rotas (menos as três liberadas); trocar a senha libera, revoga as outras e mantém a pessoa
logada; desativar conta derruba suas sessões; mestre e equipe funcionam; Firebase intacto.
Fumaça local como na Fase 1, mais: senha fraca antiga não entra no sistema até trocar.

## Calls minhas (a conferir)
- Bloqueio na hora em vez de aviso com prazo; 2 h de inatividade; sem migração de sessões.
- PR empilhado sobre `feat/seguranca-fase1` (#144), pois a Fase 2 usa `ipDoCliente`, a política
  de senha e o bloqueio persistente; vira PR para `acompanhamento` quando o #144 for mesclado.
