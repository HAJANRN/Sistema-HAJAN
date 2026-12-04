/**
 * HAJAN — PDFs das instruções JBS do Gmail para uma pasta do Google Drive.
 *
 * Roda no Google Apps Script da conta da equipe (script.google.com). A cada 10 minutos procura as
 * respostas do Leandro com PDF de instrução e salva os anexos numa pasta do Drive; o Sistema HAJAN
 * lê essa pasta e mostra "PDF chegou" em Novo pedido → Instruções fechadas.
 *
 * O script só LÊ os e-mails: não apaga, não move e não responde nada. Ele marca a conversa com o
 * rótulo "HAJAN/instrucao-salva" para você ver o que já foi salvo.
 *
 * Instalação: veja docs/instrucoes-gmail.md. Preencha CONFIG aqui no Apps Script — nunca no GitHub.
 */
var CONFIG = {
  // Id da pasta do Drive (o trecho depois de /folders/ no link da pasta).
  PASTA_ID: '',
  // E-mail(s) de quem manda os PDFs das instruções.
  REMETENTES: [],
  // Palavras do assunto das conversas de instrução.
  ASSUNTO: 'instrução OR instrucao OR instruções OR instrucoes',
  // Quantos dias para trás procurar.
  DIAS: 14,
};

var ROTULO = 'HAJAN/instrucao-salva';
var CHAVE_PROCESSADAS = 'processadas';
// O Apps Script guarda no máximo 9 KB por propriedade: a lista fica bem abaixo disso.
var LIMITE_CARACTERES = 8000;
var DIA_MS = 24 * 60 * 60 * 1000;

/** Chamado pelo gatilho a cada 10 minutos (e pode ser rodado à mão para testar). */
function salvarInstrucoes() {
  if (!CONFIG.PASTA_ID || !CONFIG.REMETENTES.length) {
    throw new Error('Preencha CONFIG.PASTA_ID e CONFIG.REMETENTES no topo do script.');
  }
  var pasta = DriveApp.getFolderById(CONFIG.PASTA_ID);
  var rotulo = GmailApp.getUserLabelByName(ROTULO) || GmailApp.createLabel(ROTULO);
  var propriedades = PropertiesService.getScriptProperties();
  // id da mensagem → data dela (ms). Só precisa lembrar do que a busca ainda alcança.
  var jaFeitas = {};
  try {
    jaFeitas = JSON.parse(propriedades.getProperty(CHAVE_PROCESSADAS) || '{}') || {};
  } catch (erro) {
    jaFeitas = {};
  }
  var remetentes = CONFIG.REMETENTES.map(function (e) {
    return String(e).trim().toLowerCase();
  });

  var busca =
    'from:(' + remetentes.join(' OR ') + ') has:attachment filename:pdf subject:(' + CONFIG.ASSUNTO + ') newer_than:' + CONFIG.DIAS + 'd';
  var conversas = GmailApp.search(busca, 0, 100);
  var salvos = 0;
  var fuso = Session.getScriptTimeZone();

  conversas.forEach(function (conversa) {
    var marcou = false;
    conversa.getMessages().forEach(function (mensagem) {
      var id = mensagem.getId();
      if (jaFeitas[id]) return;
      var de = String(mensagem.getFrom()).toLowerCase();
      var doRemetente = remetentes.some(function (r) {
        return de.indexOf(r) !== -1;
      });
      if (!doRemetente) return;
      var quando = Utilities.formatDate(mensagem.getDate(), fuso, 'yyyy-MM-dd HHmm');
      mensagem.getAttachments().forEach(function (anexo) {
        var nome = anexo.getName() || 'instrucao.pdf';
        var ehPdf = anexo.getContentType() === 'application/pdf' || /\.pdf$/i.test(nome);
        if (!ehPdf) return;
        pasta.createFile(anexo.copyBlob().setName(quando + ' - ' + nome));
        salvos += 1;
      });
      jaFeitas[id] = mensagem.getDate().getTime();
      marcou = true;
    });
    if (marcou) conversa.addLabel(rotulo);
  });

  try {
    propriedades.setProperty(CHAVE_PROCESSADAS, JSON.stringify(podar(jaFeitas, Date.now())));
  } catch (erro) {
    console.log('Não consegui guardar a lista de mensagens processadas: ' + erro);
  }
  console.log(salvos + ' PDF(s) salvos na pasta.');
}

/**
 * Esquece mensagens que a busca não alcança mais (mais velhas que DIAS + 1) e, se ainda assim
 * passar do limite, as mais antigas.
 */
function podar(jaFeitas, agora) {
  var corte = agora - (CONFIG.DIAS + 1) * DIA_MS;
  var ids = Object.keys(jaFeitas)
    .filter(function (id) {
      return Number(jaFeitas[id]) >= corte;
    })
    .sort(function (a, b) {
      return Number(jaFeitas[b]) - Number(jaFeitas[a]);
    });
  var resultado = {};
  var tamanho = 2;
  for (var i = 0; i < ids.length; i += 1) {
    var item = JSON.stringify(ids[i]).length + String(jaFeitas[ids[i]]).length + 2;
    if (tamanho + item > LIMITE_CARACTERES) break;
    resultado[ids[i]] = jaFeitas[ids[i]];
    tamanho += item;
  }
  return resultado;
}

/** Rode uma vez: cria o gatilho de 10 em 10 minutos (e apaga gatilhos antigos deste script). */
function instalar() {
  ScriptApp.getProjectTriggers().forEach(function (gatilho) {
    if (gatilho.getHandlerFunction() === 'salvarInstrucoes') ScriptApp.deleteTrigger(gatilho);
  });
  ScriptApp.newTrigger('salvarInstrucoes').timeBased().everyMinutes(10).create();
  salvarInstrucoes();
}

/** Para desligar: apaga o gatilho. */
function desinstalar() {
  ScriptApp.getProjectTriggers().forEach(function (gatilho) {
    if (gatilho.getHandlerFunction() === 'salvarInstrucoes') ScriptApp.deleteTrigger(gatilho);
  });
}
