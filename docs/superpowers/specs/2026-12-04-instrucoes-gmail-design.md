# PDFs das instruções JBS chegam sozinhos do Gmail

## Por quê
No fluxo CXS, o escritório pede ao Leandro (JBS) os PDFs das instruções fechadas por e-mail
("Solicitação do PDF da instrução …", montado pelo Emissor Local). Ele responde no **Gmail da
equipe** com os PDFs. Hoje cada PDF é baixado do e-mail e enviado à mão em Novo pedido →
"Instruções fechadas". A meta é tirar esse vaivém: o PDF que chegou aparece pronto para carregar.

## Objetivo
- PDF de instrução que chega no Gmail da equipe aparece na lista de instruções do Novo pedido
  como **"PDF chegou"**, com o botão **Carregar**, que preenche o formulário como o envio manual faz.
- O operador confere e clica em **Gerar pedido** como hoje.

## Não-objetivos
- Gerar pedido sozinho (decidido: só deixar pronto; numeração e histórico continuam sob conferência).
- Ler o relatório "Pedido Comercial" por e-mail, ou notas fiscais (já vêm do Drive).
- Enviar o e-mail de pedido ao Leandro (é outro trabalho: trazer as atualizações do Emissor Local).

## Anti-objetivos (falha mesmo funcionando)
- Guardar senha ou token do Gmail no sistema, ou dar ao sistema leitura da caixa inteira.
- Importar PDF de outra conversa (boleto, nota, proposta) como instrução.
- O mesmo PDF virar duas entradas, ou um PDF ilegível sumir sem aviso.

## Restrições
- Gmail pessoal da equipe (não Workspace com delegação): conta de serviço não lê a caixa.
- O sistema já lê o Google Drive com conta de serviço (`server/driveNotas.js`: JWT RS256, REST via
  fetch, `FRIBOI_DRIVE_CREDENCIAIS`), sem pacote novo. Reusar.
- Railway é o servidor principal; segredos ficam em variáveis do painel, colocadas pelo usuário.
- Testes só com dados fictícios. Nenhum id de pasta, e-mail ou token no GitHub.

## Abordagens consideradas
- **A. Apps Script no Gmail salva os PDFs numa pasta do Drive; o sistema lê a pasta (escolhida).**
  Sem senha do e-mail no sistema; o sistema só vê a pasta; reaproveita o leitor do Drive. Custa
  instalar o script uma vez e até ~10 min de atraso.
- B. Gmail API direto no servidor com OAuth: app não verificado tem autorização que vence em 7 dias
  e o sistema leria a caixa toda.
- C. IMAP com senha de app: senha com acesso à caixa toda guardada no servidor e pacote novo.

## Como fica

### 1. Script no Gmail (Apps Script, na conta da equipe)
- Arquivo no repositório: `scripts/apps-script/instrucoes-gmail.gs`, com guia de instalação
  `docs/instrucoes-gmail.md` (passo a passo em português, com prints opcionais).
- Configuração no topo do script: id da pasta do Drive de destino e `REMETENTES` (lista; hoje só
  o e-mail do Leandro, digitado pelo usuário na instalação — nunca no repositório).
- Como chega (dito pelo usuário): o Leandro **responde na mesma conversa** do pedido
  ("RE: Solicitação do PDF da instrução …"), e **um PDF traz várias instruções**. Só ele manda.
- Busca: `from:(<remetentes>) has:attachment filename:pdf subject:(instrução OR instrucao OR instruções)
  newer_than:14d`. O filtro de remetente deixa de fora o nosso próprio e-mail de pedido e qualquer
  outro anexo da conversa enviado por outra pessoa.
- Para cada **mensagem** ainda não processada: salva cada anexo `.pdf` na pasta, com o nome
  `AAAA-MM-DD HHmm - <nome original>.pdf`, e marca a mensagem como processada (rótulo
  `HAJAN/instrucao-salva` na conversa + id da mensagem guardado nas propriedades do script,
  porque rótulo é por conversa e a conversa pode ganhar respostas novas).
- Gatilho de tempo a cada 10 minutos. Só lê; não apaga nem responde e-mail.

### 2. Servidor lê a pasta
- Variável nova: `FRIBOI_DRIVE_INSTRUCOES_PASTA` (id da pasta). Sem ela, módulo desligado (como as notas).
- A pasta precisa estar compartilhada (leitor) com o e-mail da conta de serviço que já existe.
- A cada `FRIBOI_DRIVE_INTERVALO_MIN` (padrão 15; mínimo 5) e ao ligar: lista PDFs da pasta,
  baixa os que ainda não estão na tabela (por id do arquivo no Drive), lê com o mesmo caminho do
  envio manual (`extrairPedidos` → `montarPedidoInstrucao`).
- **Um PDF, várias instruções:** hoje `montarPedidoInstrucao` escolhe uma instrução e avisa das
  outras. Passa a aceitar qual instrução montar (`instrucao`, `inst_filial`) e há uma função que
  lista todas as instruções de um PDF. Cada instrução do PDF vira uma entrada.
- Tabelas novas:
  - `emissor_instrucoes_pdf`: `drive_id` (chave), `nome`, `recebido_em` (data do arquivo no
    Drive), `pdf` (BLOB), `erro` (texto, quando não deu para ler ou não achou instrução).
  - `emissor_instrucoes_recebidas`: (`drive_id`, `instrucao`, `inst_filial`) — uma linha por
    instrução encontrada no PDF.
  - O banco fica no volume do Railway (`sistema-hajan-volume`), que sobrevive ao deploy; PDFs de
    instrução são pequenos. Apaga-se o que tiver mais de 60 dias (mesma janela da lista).
- Mesma instrução em dois PDFs (reenvio/correção): a lista usa o PDF mais recente (`recebido_em`).
- O envio manual (botão de PDF na tela) ganha o mesmo comportamento: PDF com várias instruções
  mostra um quadro por instrução, em vez de montar só uma.
- Rota `POST /api/emissor/jbs/sincronizar-instrucoes` (procura agora) e situação (última leitura, erro).

### 3. Tela (Novo pedido → Instruções fechadas)
- A lista de instruções ganha a coluna/etiqueta **"PDF chegou HH:MM"** e o botão **Carregar**.
  Carregar = mesma resposta do `POST /jbs/instrucao`, montada com o PDF guardado e a instrução
  escolhida (rota `GET /api/emissor/jbs/instrucao-recebida/:driveId?instrucao=&instFilial=`).
- Instrução cujo pedido HAJAN já foi gerado continua com a situação de hoje ("pedido … gerado")
  e com o PDF/Carregar disponível (para conferir); a etiqueta não muda a situação.
- PDF recebido de instrução que não está na lista (relatório ainda não importado): aparece numa
  linha "Recebidos sem instrução na lista", também com Carregar.
- PDF com erro: linha de aviso com o nome do arquivo e o motivo.
- Botão "Procurar agora" ao lado do título; o envio manual de PDF continua.

## Decisões tomadas por quem escreveu (conferir)
- Filtro por remetente + assunto com "instrução" + anexo PDF, últimos 14 dias.
- PDFs guardados no banco por 60 dias.
- Instrução já gerada continua mostrando o PDF recebido.
- Leitura do Drive com a mesma conta de serviço (escopo só leitura) e o mesmo intervalo das notas,
  em temporizador próprio.

## Fica com quem constrói
- Nomes de funções, estrutura do módulo (pode estender `driveNotas.js` ou criar `driveInstrucoes.js`).
- Texto exato das etiquetas e avisos, dentro do tom da tela atual.
