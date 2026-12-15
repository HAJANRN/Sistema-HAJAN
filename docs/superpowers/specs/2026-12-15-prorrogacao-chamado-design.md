# Prorrogação, 2º passo (chamado) e aviso de resposta — design

Data: 2026-12-15. Pedido do usuário: "preciso do segundo passo da prorrogação e que notifique quando responderem o e-mail".

## Intenção

Hoje o botão "E-mail de prorrogação" (pedidos CHQ e SPG, PRs #138 e #148) monta o 1º e-mail, que a pessoa abre no Gmail e envia. O pedido da JBS responde "Ok" autorizando. Depois disso a HAJAN precisa **abrir um chamado** com o analista da JBS: outro e-mail, com uma tabela por nota (valor, vencimento, dias a prorrogar, nova data), o e-mail de autorização anexado, as notas e o **formulário "Solicitação de Prorrogação de Título Financeiro"** (planilha, um por nota) preenchido.

O trabalho é dos dois lados do mesmo ciclo: (1) montar o chamado e o formulário sem refazer tudo à mão; (2) saber quando alguém responde, sem ficar abrindo a caixa de e-mail.

## O que o usuário decidiu

- Conectar a caixa do Gmail por **senha de app (IMAP)**, **somente para a notificação** de resposta.
- O sistema **monta** o e-mail do chamado para a pessoa **conferir e corrigir antes de enviar**; quem envia é a pessoa. O sistema não envia e-mail.
- Também existe a **marcação manual** ("respondido") com lembrete, que vale mesmo sem a conexão com o Gmail.

## Objetivos

- Tela "Abrir chamado" no pedido: tabela de parcelas por nota (digitada), nova data calculada, assunto e corpo editáveis, no modelo dos e-mails da HAJAN.
- Gerar o formulário preenchido (um arquivo por nota) a partir do modelo da planilha, com o mesmo layout.
- Registrar cada prorrogação (1º e-mail e chamado) com a situação: aguardando resposta, respondida, cancelada.
- Avisar no sino de Notificações (e no pop-up) quando chegar resposta; avisar de novo, uma vez, quando passar do prazo sem resposta.

## Fora do escopo (não fazer)

- Enviar e-mail, criar rascunho no Gmail ou anexar arquivos automaticamente.
- Ler a caixa para qualquer outro fim; apagar, mover ou marcar como lida qualquer mensagem.
- Importar parcelas/vencimentos de uma base financeira ou ler os boletos das notas (os valores e vencimentos são digitados).
- Anexar o PDF das notas ou o e-mail de autorização: a pessoa anexa ao enviar.
- Prorrogação em caixaria (CXS): o botão atual de atraso de caixaria não muda.

## Anti-objetivos

- Vazar a senha de app (nunca em código, banco, log, resposta da API ou teste).
- Aviso falso: avisar "respondida" para uma mensagem que não é resposta daquela prorrogação.
- A conexão com o Gmail derrubar o servidor ou travar o resto do sistema quando falhar.
- Dados reais (clientes, notas, valores, CNPJ, nomes de pessoas) no repositório, que é público.

## Abordagens consideradas

- **A. Senha de app do Gmail (IMAP) — escolhida.** Simples, não vence, sem projeto no Google. Risco: a senha dá acesso amplo à conta; mitigado com leitura somente (caixa aberta em modo de leitura, sem alterar marcações), segredo só em variável do servidor.
- B. API do Gmail com OAuth: acesso mais estreito, mas exige projeto no Google Cloud e a autorização pode expirar; trabalho e manutenção bem maiores.
- C. Só manual: sempre existe como reserva, mas não avisa sozinha.

## Como funciona

### Registro das prorrogações

Tabela nova `prorrogacoes`: id, pedido (tipo, número, rota), cliente (apelido e nome), etapa (`pedido` = 1º e-mail, `chamado` = 2º), notas (lista), assunto, situação (`aguardando` | `respondida` | `cancelada`), criada_em, respondida_em, remetente e assunto da resposta, aviso_atraso_em.
- O registro nasce quando a pessoa clica **"Abrir no Gmail"** no 1º e-mail ou **"Registrar envio"** no chamado. É a pessoa que declara que enviou: o sistema não vê o envio.
- A tela do pedido mostra a lista das prorrogações dele com situação e os botões "Marcar como respondida" e "Cancelar".

### Tela "Abrir chamado"

Botão ao lado de "E-mail de prorrogação", nos pedidos CHQ e SPG. Uma janela por cliente do pedido (igual à do 1º e-mail):
- Cliente/loja (cadastro, como hoje), nota(s) do pedido (editáveis).
- **Parcelas por nota**: linhas "valor" e "vencimento" digitadas; "dias a prorrogar" uma vez para todas; **nova data = vencimento + dias** calculada (corrige o erro de ano do e-mail manual).
- Assunto e corpo montados no modelo dos e-mails da HAJAN (pedido "Favor abrir Chamado p/ solicitar Prorrogação por Atraso na Entrega conforme autorizado vide e-mail anexo", cliente com código, uma tabela por NF, lista dos anexos que a pessoa deve juntar, assinatura). Tudo editável; o texto editado não é sobrescrito.
- Destinatário digitado e lembrado no navegador (como no 1º e-mail).
- **"Baixar formulário(s)"**: um .xlsx por nota. **"Abrir no Gmail"** abre o rascunho (link de composição, sem anexos) e registra a prorrogação.

### Formulário (planilha)

- O **modelo** da planilha fica guardado no **servidor** (volume de dados), não no repositório: contém nomes de pessoas e da empresa. Enviado uma vez por quem gere o sistema (administração/TI), com opção de trocar.
- O servidor preenche o modelo **editando o XML da planilha dentro do .xlsx** (fflate, já é dependência), para manter formatação e imagens do modelo. Campos: data, unidade de carregamento, cliente (nome e código), divisão comercial, tabela de parcelas (NF, valor, vencimento, dias, nova data) e o motivo marcado ("Atraso na entrega do cliente"). Os demais campos do modelo ficam como estão.
- Nome do arquivo: `FORMULARIO PRORROGACAO NF JBS <nota> Pedido Hajan <tipo> <número> <unidade> - <cliente>.XLSX`.
- Evitar a biblioteca `xlsx` para escrever: ela perde formatação e é a que a fase de segurança 3 vai substituir.

### Leitor da caixa (aviso de resposta)

- Módulo no servidor que, a cada 5 minutos, conecta por IMAP (biblioteca consagrada, p. ex. `imapflow`) à caixa do Gmail, abre **somente leitura**, busca as mensagens recebidas desde a prorrogação aberta mais antiga e **não altera nada**.
- Configuração só por variáveis de ambiente (`FRIBOI_GMAIL_USUARIO`, `FRIBOI_GMAIL_SENHA_APP`). Sem elas o leitor fica desligado e o sistema funciona só no modo manual; a tela mostra "aviso automático desligado".
- Uma mensagem **casa** com uma prorrogação aberta quando: veio de outro remetente que não a própria conta, chegou depois do registro, e o assunto (ou o cabeçalho de resposta) leva o mesmo assunto/nota registrado ("Re:" ignorado). Casando, a prorrogação vira `respondida` e cria **uma** notificação (chave única por mensagem) para as equipes logística e vendas, que abre a tela do pedido.
- A busca começa na **mais tardia** entre a prorrogação aberta mais antiga e 30 dias atrás; prorrogações mais antigas que isso não são casadas pelo leitor (o lembrete de 2 dias já foi dado e a pessoa pode marcar à mão).
- Guarda só remetente, assunto e data da resposta; **não guarda o corpo** nem anexos.
- Falha de conexão/senha: registra uma linha de erro sem segredo, tenta de novo na próxima rodada, mostra o estado na tela de configuração; nunca derruba o servidor.
- **Lembrete**: prorrogação `aguardando` há mais de 2 dias corridos gera uma notificação única de "sem resposta".

## Decisões tomadas pelo redator (conferir)

- **Mapa do modelo:** fixo no código, para o modelo atual da planilha (uma folha; célula C6 data, G6 unidade de carregamento, C8 cliente com código, G8 divisão comercial, tabela de parcelas a partir da linha 16 com as colunas C a G: NF, valor, vencimento, dias, nova data; as linhas 16 a 18 comportam 3 parcelas, o que cobre o caso normal de 3 boletos; acima disso a tela avisa). Representante e gerente já vêm no modelo. O "X" do motivo é uma **forma desenhada** (caixa de texto) no desenho da planilha, já posicionada em "Atraso na entrega do cliente": por isso o preenchimento edita só o XML das células e **não toca no desenho nem na imagem**. Quem enviar um modelo diferente precisa manter esse layout; o servidor confere células-chave (títulos "Cliente:", "NF", "Valor") e recusa um modelo que não bata.
- **Testes:** o construtor cria um modelo falso (nomes inventados) com o mesmo layout; nenhum dado real no repositório.
- **Unidade e divisão:** digitadas na janela, lembradas no navegador (o campo "Unidade do pedido" já existe no 1º e-mail e é reaproveitado, sem valor inicial fixo para SPG); divisão comercial inicia em 1.
- **Casamento da resposta:** vale **qualquer mensagem recebida de outro remetente, depois do registro, cujo assunto traga um dos números de nota registrados**. É de propósito frouxo: um alerta a mais custa um clique, um alerta perdido custa um atraso, e existe a marcação manual. A janela avisa para não tirar o número da nota do assunto. Não depende do assunto exato nem do "Re:".
- **Primeira conexão e histórico:** só mensagens posteriores ao registro mais antigo ainda aguardando; prorrogações marcadas à mão, respondidas ou canceladas saem da busca, então nada antigo dispara aviso.
- **Resposta ao 1º e-mail:** vira só "respondida" (o sistema não lê o conteúdo, então não afirma "autorizada"). A notificação abre o pedido, onde a lista de prorrogações mostra o botão "Abrir chamado".

## Restrições

- Segue o padrão de notificações existente (`criarNotificacaoUmaVez`) e as regras de acesso por equipe da fase 2 de segurança; novas rotas em `/api/prorrogacoes` abertas às equipes logística e vendas; o envio do modelo da planilha só para administração/TI.
- Nada de dados reais em código, testes, commits ou PR (repositório público): exemplos e testes usam nomes e números inventados.
- Uma nova dependência para IMAP é aceitável; sem outras.

## Fica a cargo de quem for construir

Layout exato da tela, texto fino dos e-mails dentro do modelo dado, nomes de tabela e colunas, o desenho do casamento do assunto, limite de parcelas por nota que o modelo comporta, como mostrar o estado do leitor.
