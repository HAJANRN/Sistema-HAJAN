# Relatório dos testes de hospedagem

Sistema HAJAN (Acompanhamento de entregas + Emissor de pedidos, servidor Node). Testes feitos em
27 a 30/11/2026 para decidir **onde hospedar o sistema**. A decisão ainda está em aberto; este
documento registra o que foi testado, o que funcionou e o que falta em cada opção.

## Resumo

| Opção | Testado | Resultado | O que falta para uso real |
|---|---|---|---|
| **PC do escritório + túnel Cloudflare** | Ponta a ponta, pela internet | ✅ **Funcionou**: tela, API e login com a senha do escritório | Endereço fixo; apontar para o servidor real atualizado; o PC precisa ficar ligado |
| **Render** (serviço `Sistema-HAJAN`) | Build e partida do container | ✅ Build ok; ⏸ para de propósito sem banco (plano grátis não tem disco) | Plano pago + disco em `/data`; senha (Secret File); copiar o banco |
| **Firebase Hosting** (`sistema-hajan.web.app`) | Tela publicada; repassador do `/api` testado no emulador | ✅ Tela no ar com aviso claro; ✅ repassador ok no emulador | Plano Blaze; publicar o repassador; túnel até o PC (ou migração completa) |

O ponto que pesa em todas as opções: o servidor **lê as planilhas e PDFs do `S:`** e grava num banco
SQLite (`hajan.db`). Nenhuma hospedagem na nuvem enxerga o `S:`. Por isso, ou o servidor continua no
PC e a nuvem só dá o acesso, ou os dados passam a vir do Google Drive (migração do
`docs/plano-migracao-firebase.md`).

## 1. PC do escritório + túnel Cloudflare (30/11/2026)

**Montagem**
- Instância **só de teste** do servidor, na porta 8790, com o código atual do branch `acompanhamento`
  (todas as telas exigem login).
- **Cópia** do banco: o teste não altera o banco do escritório. Lê pedidos e faturamento do `S:`, mas
  grava PDFs, anexos e clones numa pasta de teste, não nas pastas do escritório.
- Túnel rápido do Cloudflare (`cloudflared`, binário oficial, assinatura digital válida da
  Cloudflare, Inc.). Gera um endereço `https://….trycloudflare.com`, com HTTPS, sem conta nem
  custo. Conectou pelo nó de São Paulo.

**Resultados, acessando pelo link público**

| Teste | Resultado |
|---|---|
| Tela de login | ✅ abre |
| `/api/health` | ✅ 200 |
| `/api/orders`, `/api/emissor/base`, `/api/status` sem login | ✅ 401 (recusados) |
| Login com usuário `admin` e a senha do escritório | ✅ entrou (confirmado pelo usuário) |

**Limitações**
- O endereço muda sempre que o túnel reinicia (túnel rápido é para teste). Endereço fixo exige
  túnel nomeado do Cloudflare com domínio próprio, ou o Tailscale Funnel.
- Só funciona com o PC e o túnel ligados.
- Todo acesso pelo túnel chega ao servidor como se viesse do próprio PC. Com isso, o bloqueio de 5
  senhas erradas vale para todos ao mesmo tempo (15 minutos).
- As alterações feitas pelo link ficaram na cópia do banco, não no sistema do escritório.

**Achado de segurança.** O servidor que o escritório usa na porta **8787** (aberto pelo
`servidor.cmd`, código anterior ao branch `acompanhamento`) **entrega `/api/orders` sem login**.
Na rede interna isso era aceitável. Atrás de um túnel, qualquer pessoa com o link veria os pedidos.
**Esse servidor não deve ser exposto** até ser atualizado para o código atual.

## 2. Render (30/11/2026)

**Situação encontrada.** O serviço `Sistema-HAJAN` (plano free, região Oregon) construía o branch
`main`, que tem o **Emissor antigo em Python/Streamlit**. A partida falhava: faltavam
`FRIBOI_USUARIO` e o arquivo com o hash da senha. Mesmo com isso corrigido, o app exigiria o banco
num disco persistente, que o plano grátis não tem.

**O que foi feito**
- `Dockerfile` do sistema atual (Node 26) e `docker/conferir.mjs`, que antes de abrir confere o
  banco, o login e a permissão de escrita (PR #8).
- O serviço passou a construir o branch `acompanhamento`.
- O primeiro build falhou com `tsc: not found`: `NODE_ENV=production` antes do `npm ci` pulava as
  dependências de build. Corrigido no PR #9.

**Resultado do deploy com a correção**
- Instalação: 618 pacotes; build da tela: ✅ `built in 279ms`; imagem gerada e enviada.
- Partida: ✅ parou de propósito com `Banco não encontrado em /data/hajan.db.`, o comportamento
  esperado sem disco.

**Para funcionar**
- Plano pago com **disco persistente** em `/data` (sem disco, os pedidos se perdem a cada reinício
  ou atualização).
- `FRIBOI_USUARIO` e um *Secret File* com o hash da senha do escritório em `FRIBOI_SENHA_ARQUIVO`.
- Copiar o `data/hajan.db` para `/data/hajan.db` (via SSH do Render, só nos planos pagos).
- Health check `/api/health`.
- Mesmo assim, as planilhas do `S:` não chegam: os dados ficam como estão no banco copiado.

## 3. Firebase (27 a 30/11/2026)

**Hosting.** A tela está publicada em `sistema-hajan.web.app`. Sem a API na nuvem, ela mostra
"O servidor do sistema não está disponível por este endereço" (PR #7). Regras de cache conferidas no
Hosting real: página e rotas com `no-cache`, `assets/` com cache de 1 ano.

**Login (Fase 1).** Login por **nome de usuário** no Firebase Authentication (PRs #5 e #6), desligado
por padrão (`FRIBOI_AUTH=firebase`). Testado no emulador local: entra, lista os pedidos, abre o
emissor e recusa conta sem papel, token falso e senha errada.

**Repassador do `/api`.** Uma Cloud Function que leva o `/api` do link `sistema-hajan.web.app` até o
servidor no PC, por um túnel. Testada no emulador (Hosting → função → servidor):
- login, 494 pedidos, emissor, recusas e sair: ✅ 9 de 9;
- com o PC fora do ar: ✅ 503 com "o servidor do escritório não respondeu".

Achado nesse teste: o Hosting **descarta o cookie de login** quando a resposta não tem
`Cache-Control: private`. Corrigido no servidor (`private, no-store` no `/api`).

**Ainda não está no GitHub:** o código do repassador (`functions/`), a ligação do `/api` no
`firebase.json` e o ajuste de cache estão só na cópia de trabalho do escritório. Nada disso foi
publicado.

**Para funcionar:** plano **Blaze** (Cloud Functions/Cloud Run exigem); publicar o repassador; um
túnel com endereço fixo até o PC; ativar o login por e-mail/senha e criar os usuários.

## Comparação para a decisão

| Critério | PC + túnel | Render | Firebase + túnel | Firebase (migração completa) |
|---|---|---|---|---|
| Dados do `S:` | ✅ lidos direto | ❌ não chegam | ✅ (servidor no PC) | ⚠️ só via Google Drive |
| Funciona com o PC desligado | ❌ | ✅ | ❌ | ✅ |
| Exige cartão / plano pago | Não (túnel rápido); domínio para endereço fixo | Sim (disco) | Sim (Blaze) | Sim (Blaze) |
| Mudança no código | Nenhuma | Pronta (PRs #8 e #9) | Repassador pronto, não publicado | Grande (fases 2 a 5 do plano) |
| Endereço | Temporário (teste) | `sistema-hajan.onrender.com` | `sistema-hajan.web.app` | `sistema-hajan.web.app` |

Os custos de cada opção não foram levantados neste teste; os preços mudam e precisam ser conferidos
nos sites antes da decisão.

## Pendências

1. Escolher a hospedagem.
2. Atualizar o servidor do escritório (8787) para o código do branch `acompanhamento` antes de
   expô-lo de qualquer forma.
3. Para uso real pela internet, preferir o login por usuário (Fase 1) à senha única do escritório.
