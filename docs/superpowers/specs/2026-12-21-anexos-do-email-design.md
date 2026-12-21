# Anexos do e-mail entram sozinhos, pelo servidor — desenho

Data: 2026-12-21. Pedido do usuário: "coloque todos os arquivos que pegamos do email de forma automática sem erros".

## Por quê

Três tipos de planilha da JBS chegam por e-mail e hoje dependem de um script do Google Apps Script instalado à mão:
tabela de preços da semana, planilhas dos abatimentos (AP´s, posição de títulos, RA) e o relatório FATURAMENTO HAJAN.
Os scripts de preços e abatimentos **nunca foram instalados** (o registro de atividade de 08–21/12 não tem nenhuma chamada deles; os envios
de 09/12 e 18/12 foram feitos pela tela). O script do estoque roda todo dia, mas, quando falha (dois erros 400 em 11 e 18/12), ninguém vê.
O que mais atrapalha é a falha silenciosa: o servidor não sabe se o e-mail não veio ou se o script parou.

## Decisões do usuário

- O servidor busca os anexos (opção B); nada novo é instalado no Google. A conta Gmail do leitor de prorrogações (IMAP, só leitura) é a mesma que recebe esses e-mails.
- **Fora do escopo:** estoque (fica com o script, "está ok"), PDFs de instrução (chegam como resposta de e-mail; "deixe como está") e o PDF PEDIDOS HAJAN.
- O envio manual pela tela continua existindo.

## Metas

1. Preços, abatimentos (`ap`, `titulos`, `ra`) e faturamento entram sozinhos, com as mesmas regras de remetente, assunto e nome de arquivo dos scripts.
2. Toda tentativa fica registrada (chegou, entrou, recusada e por quê), visível numa tela para Administração e TI.
3. Falha ou atraso gera aviso (sino) uma vez, sem repetir a cada rodada.

## Não metas / anti-metas

- Não apagar, mover, marcar como lida nem responder e-mail (caixa aberta só para leitura, download com PEEK).
- Não importar arquivo de remetente falso: não basta o campo "De"; o Gmail precisa ter aprovado o remetente (cabeçalho Authentication-Results com dkim/dmarc = pass).
- Não substituir dado novo por mais antigo (a regra da data do e-mail dos abatimentos continua).
- Não alterar o leitor de prorrogações nem os scripts existentes (ficam no repositório como alternativa).

## Abordagens consideradas

- **A. Instalar os scripts do Google.** Sem código novo, mas depende de instalação manual (o que falhou duas vezes) e não dá visibilidade ao servidor.
- **B. Servidor busca os anexos pela conexão IMAP que já existe (escolhida).** Tudo fica num lugar, com registro; custa código novo (baixar anexo, regras, painel).
- **C. Os dois.** Duplica a entrada; descartada.

## Desenho (B)

**Busca** (`server/anexosGmail.js`, novo). Rodada própria, a cada 10 minutos, independente do leitor de prorrogações (um não derruba o outro), com limite de tempo por rodada.
`abrirCaixaImap` ganha `anexosDesde(data)` (lista cada anexo: uid, parte, nome, tamanho, remetente, assunto, data, autenticação) e `baixarAnexo(uid, parte, maxBytes)` (PEEK, só leitura).
Janela: 7 dias (preços: 10, como o script). Só e-mails que passaram a autenticação.

**Regras** (tabela no código, copiada dos scripts): `precos` (nome `TABELA*.xlsx`; remetente por `FRIBOI_GMAIL_PRECOS_REMETENTE`, senão o domínio `friboi.com.br` — minha escolha, o script exigia o endereço completo), `ap` e `titulos` (assunto "POSIÇÃO TÍTULO", nomes `APS DISPONIVEIS*` e `POSICAO DE TITULO - HAJAN*`), `ra` (assunto "RAs Assinatura", `RA AGUARDANDO ASSINATURA*`), `faturamento` (`FATURAMENTO HAJAN*.xlsx`, sem assunto). Nome comparado sem acento, sem apóstrofo, em maiúsculas. De cada regra vale só o anexo mais recente.

**Entrega.** Os trechos que as rotas do script já usam viram funções exportadas e são chamadas direto: `receberPrecos` (estoqueRoutes), `receber` dos abatimentos e `receberRelatorio` da conferência. Rotas e comportamento atuais não mudam.

**Memória e registro.** Tabela `entradas_email` (tipo, chave = messageId + nome + tamanho, data do e-mail, tentativas, resultado `ok` | `ignorado` | `erro`, mensagem do erro, primeira e última tentativa). Anexo com `ok`/`ignorado` não é reenviado. Erro é tentado de novo na rodada seguinte, até 3 vezes; depois fica `erro` definitivo até chegar outro e-mail.

**Avisos** (`criarNotificacaoUmaVez`, equipes Administração e TI): "Preços: o arquivo X foi recusado — motivo" (uma vez por anexo); "Preços: nenhuma tabela há N dias" quando passar do prazo do tipo (preços 8 dias; abatimentos e faturamento 3 dias — minha escolha, ajustável por constante). Sem credenciais do Gmail, o servidor registra uma vez que a busca está desligada.

**Tela** em Administração/TI: uma linha por tipo (preços, AP´s, títulos, RA, faturamento) com o último que entrou (data do e-mail), a última tentativa, o resultado e o erro; botão "Verificar agora" que roda uma rodada. API: `GET /api/entradas-email`, `POST /api/entradas-email/verificar` (só Administração e TI, igual às demais telas de gestão).

## Restrições

- Anexo só `.xlsx`, até 20 MB (mesmo limite das rotas); o nome do anexo nunca vira caminho de arquivo.
- Senha de app e conteúdo dos e-mails não entram em log nem em mensagem de erro (reusar `textoDoErro`).
- Testes: Node (`node:test`), banco em memória e uma caixa de e-mail falsa (como os testes do leitor de prorrogações).

## Fica para quem construir

Nome exato dos arquivos de teste, texto das mensagens, posição da tela na navegação de gestão e os detalhes de `imapflow` para listar e baixar partes.
