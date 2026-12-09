/**
 * HAJAN — planilha "Disponibilidade Congelado" do Gmail para o Sistema HAJAN.
 *
 * Roda no Google Apps Script da conta da equipe (script.google.com). A cada 10 minutos procura o
 * e-mail do dia com o anexo "Disponibilidade Congelado*.xlsb" e o envia ao sistema, que mostra o
 * estoque disponível na guia Vendas.
 *
 * O script só LÊ os e-mails: não apaga, não move e não responde nada. Depois de enviar com sucesso,
 * marca a conversa com o rótulo "HAJAN/estoque-enviado". Se o sistema recusar, não marca e tenta
 * de novo no próximo ciclo.
 *
 * Instalação: veja docs/estoque-gmail.md. Preencha CONFIG aqui no Apps Script — nunca no GitHub.
 */
var CONFIG = {
  // Endereço do sistema + /api/estoque/planilha (ex.: https://seu-sistema.up.railway.app/api/estoque/planilha).
  URL: '',
  // Mesmo valor da variável FRIBOI_TOKEN_ESTOQUE do sistema.
  TOKEN: '',
  // De quem vem a planilha.
  REMETENTE: 'liberato@friboi.com.br',
  // Quantos dias para trás procurar.
  DIAS: 3,
};

var ROTULO = 'HAJAN/estoque-enviado';

/** Chamado pelo gatilho a cada 10 minutos (e pode ser rodado à mão para testar). */
function enviarEstoque() {
  if (!CONFIG.URL || !CONFIG.TOKEN) {
    throw new Error('Preencha CONFIG.URL e CONFIG.TOKEN no topo do script.');
  }
  var remetente = String(CONFIG.REMETENTE).trim().toLowerCase();
  var rotulo = GmailApp.getUserLabelByName(ROTULO) || GmailApp.createLabel(ROTULO);
  var busca =
    'from:(' + remetente + ') has:attachment filename:xlsb -label:' + ROTULO + ' newer_than:' + CONFIG.DIAS + 'd';
  var conversas = GmailApp.search(busca, 0, 20);

  var candidatos = [];
  conversas.forEach(function (conversa) {
    conversa.getMessages().forEach(function (mensagem) {
      if (String(mensagem.getFrom()).toLowerCase().indexOf(remetente) === -1) return;
      mensagem.getAttachments().forEach(function (anexo) {
        if (/^Disponibilidade Congelado.*\.xlsb$/i.test(anexo.getName() || '')) {
          candidatos.push({ conversa: conversa, data: mensagem.getDate().getTime(), anexo: anexo });
        }
      });
    });
  });
  if (!candidatos.length) {
    console.log('Nenhuma planilha nova.');
    return;
  }

  // Só o mais recente importa: o estoque de ontem não serve mais.
  candidatos.sort(function (a, b) {
    return b.data - a.data;
  });
  var resposta = UrlFetchApp.fetch(CONFIG.URL, {
    method: 'post',
    contentType: 'application/octet-stream',
    headers: { 'x-token-estoque': CONFIG.TOKEN },
    payload: candidatos[0].anexo.getBytes(),
    muteHttpExceptions: true,
  });
  var codigo = resposta.getResponseCode();
  if (codigo !== 200) {
    console.log('O sistema recusou a planilha (código ' + codigo + '): ' + resposta.getContentText());
    return;
  }
  candidatos.forEach(function (c) {
    c.conversa.addLabel(rotulo);
  });
  console.log('Planilha de estoque enviada.');
}

/** Rode uma vez: cria o gatilho de 10 em 10 minutos (e apaga gatilhos antigos deste script). */
function instalar() {
  desinstalar();
  ScriptApp.newTrigger('enviarEstoque').timeBased().everyMinutes(10).create();
  enviarEstoque();
}

/** Para desligar: apaga o gatilho. */
function desinstalar() {
  ScriptApp.getProjectTriggers().forEach(function (gatilho) {
    if (gatilho.getHandlerFunction() === 'enviarEstoque') ScriptApp.deleteTrigger(gatilho);
  });
}
