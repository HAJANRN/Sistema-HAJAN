/**
 * HAJAN — tabela de preços da semana ("TABELA 03 a 07.11.xlsx") do Gmail para o Sistema HAJAN.
 *
 * Roda no mesmo projeto do Apps Script do estoque (arquivo à parte, nomes próprios para não
 * colidir com estoque-gmail.gs). A cada 30 minutos procura o e-mail com o anexo "TABELA*.xlsx" e o
 * envia ao sistema, que preenche o preço na tela "Montar mensagem" da guia Vendas.
 *
 * O script só LÊ os e-mails: não apaga, não move e não responde nada. Depois de enviar com sucesso,
 * marca a conversa com o rótulo "HAJAN/precos-enviado". Se o sistema recusar, não marca e tenta
 * de novo no próximo ciclo.
 *
 * Instalação: veja docs/estoque-gmail.md. Preencha CONFIG_PRECOS aqui no Apps Script — nunca no GitHub.
 */
var CONFIG_PRECOS = {
  // Endereço do sistema + /api/estoque/precos (ex.: https://seu-sistema.up.railway.app/api/estoque/precos).
  URL: '',
  // Mesmo valor da variável FRIBOI_TOKEN_ESTOQUE do sistema (o mesmo do script do estoque).
  TOKEN: '',
  // De quem vem a tabela de preços (e-mail completo).
  REMETENTE: '',
  // Quantos dias para trás procurar.
  DIAS: 10,
};

var ROTULO_PRECOS = 'HAJAN/precos-enviado';

/** Chamado pelo gatilho a cada 30 minutos (e pode ser rodado à mão para testar). */
function enviarPrecos() {
  if (!CONFIG_PRECOS.URL || !CONFIG_PRECOS.TOKEN || !CONFIG_PRECOS.REMETENTE) {
    throw new Error('Preencha CONFIG_PRECOS.URL, CONFIG_PRECOS.TOKEN e CONFIG_PRECOS.REMETENTE no topo do script.');
  }
  var remetente = String(CONFIG_PRECOS.REMETENTE).trim().toLowerCase();
  var rotulo = GmailApp.getUserLabelByName(ROTULO_PRECOS) || GmailApp.createLabel(ROTULO_PRECOS);
  var busca =
    'from:(' + remetente + ') has:attachment filename:xlsx -label:' + ROTULO_PRECOS + ' newer_than:' + CONFIG_PRECOS.DIAS + 'd';
  var conversas = GmailApp.search(busca, 0, 20);

  var candidatos = [];
  conversas.forEach(function (conversa) {
    conversa.getMessages().forEach(function (mensagem) {
      if (String(mensagem.getFrom()).toLowerCase().indexOf(remetente) === -1) return;
      mensagem.getAttachments().forEach(function (anexo) {
        if (/^TABELA.*\.xlsx$/i.test(anexo.getName() || '')) {
          candidatos.push({ conversa: conversa, data: mensagem.getDate().getTime(), anexo: anexo });
        }
      });
    });
  });
  if (!candidatos.length) {
    console.log('Nenhuma tabela de preços nova.');
    return;
  }

  // Só a mais recente vale: a tabela da semana passada não serve mais.
  candidatos.sort(function (a, b) {
    return b.data - a.data;
  });
  var resposta = UrlFetchApp.fetch(CONFIG_PRECOS.URL, {
    method: 'post',
    contentType: 'application/octet-stream',
    headers: { 'x-token-estoque': CONFIG_PRECOS.TOKEN },
    payload: candidatos[0].anexo.getBytes(),
    muteHttpExceptions: true,
  });
  var codigo = resposta.getResponseCode();
  if (codigo !== 200) {
    console.log('O sistema recusou a tabela de preços (código ' + codigo + '): ' + resposta.getContentText());
    return;
  }
  candidatos.forEach(function (c) {
    c.conversa.addLabel(rotulo);
  });
  console.log('Tabela de preços enviada.');
}

/** Rode uma vez: cria o gatilho de 30 em 30 minutos (e apaga gatilhos antigos deste script). */
function instalarPrecos() {
  desinstalarPrecos();
  ScriptApp.newTrigger('enviarPrecos').timeBased().everyMinutes(30).create();
  enviarPrecos();
}

/** Para desligar: apaga o gatilho. */
function desinstalarPrecos() {
  ScriptApp.getProjectTriggers().forEach(function (gatilho) {
    if (gatilho.getHandlerFunction() === 'enviarPrecos') ScriptApp.deleteTrigger(gatilho);
  });
}
