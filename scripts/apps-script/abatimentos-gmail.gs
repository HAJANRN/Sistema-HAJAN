/**
 * HAJAN — planilhas dos abatimentos (AP´s, posição de títulos e RA) do Gmail para o Sistema HAJAN.
 *
 * Roda no Google Apps Script da conta da equipe. A cada 10 minutos procura os e-mails "POSIÇÃO DE
 * TÍTULO" e "RAs agr. Assinatura" e envia os anexos à aba Anomalias → Abatimentos. O relatório
 * FATURAMENTO HAJAN….xlsx também vai por aqui, para a Conferência do faturamento. Só LÊ os e-mails:
 * não apaga, não move, não marca e não responde nada. Se o sistema recusar, tenta de novo no ciclo
 * seguinte.
 *
 * Instalação: veja docs/abatimentos-gmail.md. Preencha ABAT_CONFIG no Apps Script — nunca no GitHub.
 */
var ABAT_CONFIG = {
  // Endereço do sistema + /api/abatimentos-gmail
  URL: '',
  // Mesmo valor da variável FRIBOI_TOKEN_ESTOQUE do sistema.
  TOKEN: '',
  // Só anexos de remetentes deste domínio.
  DOMINIO: 'friboi.com.br',
  // Quantos dias para trás procurar.
  DIAS: 7,
};

// O nome é comparado sem acento, sem apóstrofo e em maiúsculas. A posição que vale é só a da HAJAN.
var ABAT_ARQUIVOS = [
  { tipo: 'ap', assunto: 'POSIÇÃO TÍTULO', nome: /^APS DISPONIVEIS.*\.XLSX$/ },
  { tipo: 'titulos', assunto: 'POSIÇÃO TÍTULO', nome: /^POSICAO DE TITULO - HAJAN.*\.XLSX$/ },
  { tipo: 'ra', assunto: 'RAs Assinatura', nome: /^RA AGUARDANDO ASSINATURA.*\.XLSX$/ },
  // Relatório de faturamento: o sistema confere com os pedidos (Anomalias → Conferência do faturamento).
  // Sem assunto fixo: vale o anexo FATURAMENTO HAJAN….xlsx. Se vier de outro domínio, preencha "dominio".
  { tipo: 'faturamento', assunto: '', nome: /^FATURAMENTO HAJAN.*\.XLSX$/ },
];

/** Chamado pelo gatilho a cada 10 minutos (e pode ser rodado à mão para testar). */
function enviarAbatimentos() {
  if (!ABAT_CONFIG.URL || !ABAT_CONFIG.TOKEN) throw new Error('Preencha ABAT_CONFIG.URL e ABAT_CONFIG.TOKEN no topo do script.');
  // Uma planilha não pode impedir a outra: o primeiro erro só é relançado no fim.
  var erros = [];
  ABAT_ARQUIVOS.forEach(function (arquivo) {
    try {
      abatEnviar_(arquivo);
    } catch (erro) {
      erros.push(erro);
    }
  });
  if (erros.length) throw erros[0];
}

function abatNome_(nome) {
  return String(nome || '').normalize('NFD').replace(/[̀-ͯ´’'`]/g, '').toUpperCase().trim();
}

function abatDoDominio_(remetente, dominio) {
  dominio = dominio || ABAT_CONFIG.DOMINIO;
  var texto = String(remetente).toLowerCase();
  var endereco = (texto.match(/<([^>]*)>\s*$/) || [null, texto])[1].trim();
  return endereco.slice(-(dominio.length + 1)) === '@' + dominio;
}

/** O anexo mais recente desse arquivo, ou null. */
function abatProcurar_(arquivo) {
  var dominio = arquivo.dominio || ABAT_CONFIG.DOMINIO;
  var busca = 'from:(' + dominio + ')' + (arquivo.assunto ? ' subject:(' + arquivo.assunto + ')' : '') + ' has:attachment filename:xlsx newer_than:' + ABAT_CONFIG.DIAS + 'd';
  var achado = null;
  GmailApp.search(busca, 0, 20).forEach(function (conversa) {
    conversa.getMessages().forEach(function (mensagem) {
      if (!abatDoDominio_(mensagem.getFrom(), dominio)) return;
      mensagem.getAttachments().forEach(function (anexo) {
        var data = mensagem.getDate().getTime();
        if (arquivo.nome.test(abatNome_(anexo.getName())) && (!achado || data > achado.data)) achado = { data: data, anexo: anexo };
      });
    });
  });
  return achado;
}

function abatEnviar_(arquivo) {
  var achado = abatProcurar_(arquivo);
  var guardado = PropertiesService.getScriptProperties();
  var chave = 'abat_' + arquivo.tipo;
  if (!achado || achado.data <= Number(guardado.getProperty(chave) || 0)) {
    console.log('Nada novo: ' + arquivo.tipo + '.');
    return;
  }
  var resposta = UrlFetchApp.fetch(ABAT_CONFIG.URL + '/' + arquivo.tipo, {
    method: 'post',
    contentType: 'application/octet-stream',
    headers: {
      'x-token-estoque': ABAT_CONFIG.TOKEN,
      'x-email-data': new Date(achado.data).toISOString(),
      'x-nome-arquivo': encodeURIComponent(achado.anexo.getName()),
    },
    payload: achado.anexo.getBytes(),
    muteHttpExceptions: true,
  });
  var codigo = resposta.getResponseCode();
  if (codigo !== 200) {
    console.log('O sistema recusou (' + arquivo.tipo + ', código ' + codigo + '): ' + resposta.getContentText());
    return;
  }
  guardado.setProperty(chave, String(achado.data));
  console.log('Enviado: ' + arquivo.tipo + '.');
}

/** Rode uma vez: cria o gatilho de 10 em 10 minutos (e apaga gatilhos antigos deste script). */
function instalarAbatimentos() {
  desinstalarAbatimentos();
  ScriptApp.newTrigger('enviarAbatimentos').timeBased().everyMinutes(10).create();
  enviarAbatimentos();
}

/** Para desligar: apaga o gatilho. */
function desinstalarAbatimentos() {
  ScriptApp.getProjectTriggers().forEach(function (gatilho) {
    if (gatilho.getHandlerFunction() === 'enviarAbatimentos') ScriptApp.deleteTrigger(gatilho);
  });
}
