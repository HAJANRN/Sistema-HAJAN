/**
 * HAJAN — planilha "Disponibilidade Congelado" e PDF "PEDIDOS HAJAN" do Gmail para o Sistema HAJAN.
 *
 * Roda no Google Apps Script da conta da equipe (script.google.com). A cada 10 minutos procura o
 * e-mail do dia com o anexo "Disponibilidade Congelado*.xlsb" e o envia ao sistema, que mostra o
 * estoque disponível na guia Vendas. No mesmo ciclo procura o PDF "PEDIDOS HAJAN*.pdf" e o envia
 * para a guia Vendas → Sugestões de carga (só quando CONFIG.REMETENTE_PEDIDOS está preenchido).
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
  // De quem vem o PDF "PEDIDOS HAJAN". Vazio = não procura pedidos.
  REMETENTE_PEDIDOS: '',
  // Quantos dias para trás procurar.
  DIAS: 3,
};

var ROTULO = 'HAJAN/estoque-enviado';
var ROTULO_PEDIDOS = 'HAJAN/pedidos-enviado';

/** Chamado pelo gatilho a cada 10 minutos (e pode ser rodado à mão para testar). */
function enviarEstoque() {
  if (!CONFIG.URL || !CONFIG.TOKEN) {
    throw new Error('Preencha CONFIG.URL e CONFIG.TOKEN no topo do script.');
  }
  // Uma parte não pode impedir a outra: o primeiro erro só é relançado depois das duas.
  var erros = [];
  [enviarPlanilha_, enviarPedidos_].forEach(function (parte) {
    try {
      parte();
    } catch (erro) {
      erros.push(erro);
    }
  });
  if (erros.length) throw erros[0];
}

function enviarPlanilha_() {
  enviarAnexoMaisRecente_({
    url: CONFIG.URL,
    remetente: CONFIG.REMETENTE,
    extensao: 'xlsb',
    nome: /^Disponibilidade Congelado.*\.xlsb$/i,
    rotulo: ROTULO,
    oQue: 'planilha de estoque',
  });
}

function enviarPedidos_() {
  if (!String(CONFIG.REMETENTE_PEDIDOS || '').trim()) return;
  var url = CONFIG.URL.replace('/api/estoque/planilha', '/api/pedidos-mtz/pdf');
  if (url === CONFIG.URL) {
    throw new Error('CONFIG.URL precisa terminar em /api/estoque/planilha.');
  }
  enviarAnexoMaisRecente_({
    url: url,
    remetente: CONFIG.REMETENTE_PEDIDOS,
    extensao: 'pdf',
    nome: /^PEDIDOS HAJAN.*\.pdf$/i,
    rotulo: ROTULO_PEDIDOS,
    oQue: 'PDF de pedidos',
    // O PDF chega como resposta numa conversa: o rótulo vale para a conversa inteira, então o
    // controle é por mensagem.
    porMensagem: true,
  });
}

function enviarAnexoMaisRecente_(pedido) {
  var remetente = String(pedido.remetente).trim().toLowerCase();
  var rotulo = GmailApp.getUserLabelByName(pedido.rotulo) || GmailApp.createLabel(pedido.rotulo);
  var semEnviadas = pedido.porMensagem ? '' : ' -label:' + pedido.rotulo;
  var busca =
    'from:(' + remetente + ') has:attachment filename:' + pedido.extensao + semEnviadas + ' newer_than:' + CONFIG.DIAS + 'd';
  var conversas = GmailApp.search(busca, 0, 20);

  var candidatos = [];
  conversas.forEach(function (conversa) {
    conversa.getMessages().forEach(function (mensagem) {
      if (String(mensagem.getFrom()).toLowerCase().indexOf(remetente) === -1) return;
      mensagem.getAttachments().forEach(function (anexo) {
        if (pedido.nome.test(anexo.getName() || '')) {
          candidatos.push({ conversa: conversa, id: mensagem.getId(), data: mensagem.getDate().getTime(), anexo: anexo });
        }
      });
    });
  });
  if (!candidatos.length) {
    console.log('Nada novo: ' + pedido.oQue + '.');
    return;
  }

  // Só o mais recente importa: o de ontem não serve mais.
  candidatos.sort(function (a, b) {
    return b.data - a.data;
  });
  var enviados = pedido.porMensagem ? PropertiesService.getScriptProperties() : null;
  if (enviados && enviados.getProperty(pedido.rotulo) === candidatos[0].id) {
    console.log('Nada novo: ' + pedido.oQue + '.');
    return;
  }
  var resposta = UrlFetchApp.fetch(pedido.url, {
    method: 'post',
    contentType: 'application/octet-stream',
    headers: { 'x-token-estoque': CONFIG.TOKEN },
    payload: candidatos[0].anexo.getBytes(),
    muteHttpExceptions: true,
  });
  var codigo = resposta.getResponseCode();
  if (codigo !== 200) {
    console.log('O sistema recusou (' + pedido.oQue + ', código ' + codigo + '): ' + resposta.getContentText());
    return;
  }
  if (enviados) enviados.setProperty(pedido.rotulo, candidatos[0].id);
  candidatos.forEach(function (c) {
    c.conversa.addLabel(rotulo);
  });
  console.log('Enviado: ' + pedido.oQue + '.');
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
