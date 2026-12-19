# Manuais de usuário do sistema HAJAN — desenho

Data: 2026-12-19. Situação: aguardando aprovação.

## Intenção

Os usuários vão começar a usar o sistema. Cada um precisa aprender o próprio trabalho,
passo a passo, sem depender de alguém ao lado.

## Objetivos

- Dois PDFs, em português simples: **Manual Administração** e **Manual Logística e Vendas**.
- Cada tela com foto marcada (números onde clicar) e o passo a passo das tarefas do dia.

## Fora do escopo

- Financeiro (Contas a pagar, Contas a receber, Dashboard financeiro): em nenhum manual.
- Anomalias: em nenhum manual, porque a tela ainda não está pronta para uso.
- Ajuda dentro do sistema, vídeo, documento on-line. No sistema, só muda o acesso da Logística à tela Vendas.

## O que seria um fracasso

- Manual que lista botões em vez de ensinar a fazer a tarefa.
- Tela ou nome diferente do que a pessoa vê ao entrar.
- Nome de cliente, valor ou pessoa real nas fotos.

## Conteúdo

| Capítulo | Administração | Logística e Vendas |
|---|:---:|:---:|
| Entrar, trocar a senha, menu, avisos | sim | sim |
| Chat | sim | sim |
| Revisor de pedidos | sim | sim |
| Caixaria | sim | sim |
| Carne com osso | sim | sim |
| Vendas | sim | sim |
| Histórico de pedidos | sim | sim |
| Cargas | sim | sim |
| Dashboard da logística | sim | sim |
| Cadastros base | sim | não |
| Usuários e Registro | sim | não |

Capítulos repetidos são escritos uma vez e usados nos dois.

## Restrições

- O acesso é por equipe (`src/acessos.ts`, `server/equipes.js`): `administracao`, `ti`,
  `logistica`, `vendas`. Logística e Vendas não veem Financeiro nem Cadastros base.
- A Logística passa a ver a tela Vendas. Mudança pronta no ramo `feat/vendas-logistica`;
  precisa estar no ar antes de o manual ser entregue.
- Financeiro (para a Administração) e Anomalias (para todos) continuam no menu; os manuais
  apenas não os ensinam.
- Antes de começarem, cada pessoa precisa de conta na equipe certa (tela Usuários).
- A versão no ar pede usuário e senha.
- A fonte das telas é o código atual (clone `C:\Users\Trabalho\HAJAN-git\Sistema-HAJAN`,
  ramo `acompanhamento`), não a pasta `Desktop\sistemas_Hajan`, que está desatualizada.

## Abordagens consideradas

1. **PDF com fotos (escolhida):** fácil de mandar e imprimir; precisa gerar de novo quando
   uma tela muda.
2. **Documento on-line:** fácil de corrigir; exige internet e liberar acesso.
3. **Aba "Ajuda" no sistema:** sempre à mão; exige mexer no sistema e publicar.

## Como será feito (escolhas minhas, podem ser trocadas)

- Texto em HTML, impresso em PDF pelo Playwright.
- Fontes e PDFs em `docs/manuais/`, para gerar de novo quando uma tela mudar.
- Fotos de uma cópia local do sistema com banco novo e dados inventados. Todas as pastas
  configuráveis (`FRIBOI_*`) apontam para pastas temporárias vazias: nada de banco de
  produção, pastas da rede, Gmail ou Drive.
- Fotos em tamanho de computador (a confirmar).
- Ordem: capítulos comuns e uma tela de exemplo primeiro, para aprovar o estilo; depois o resto.

## Fica para quem fizer

Layout do PDF, texto de cada passo, quais tarefas entram em cada tela (tiradas do código
atual) e os dados inventados.
