/**
 * HAJAN — levanta no Gmail os e-mails de cada unidade e monta uma planilha para você conferir.
 *
 * Roda no Google Apps Script da conta da equipe (script.google.com). Só LÊ os e-mails: não
 * apaga, não move, não responde e não manda nada para fora. O resultado é uma planilha no seu
 * Drive; o que estiver certo você copia para Cadastros → Unidade / planta → E-mails.
 *
 * Instalação: docs/emails-das-unidades.md. Preencha CONFIG aqui no Apps Script — nunca no GitHub.
 */
var CONFIG = {
  // Domínios das unidades, sem o "@". Ex.: ['empresa.com.br']
  DOMINIOS: [],
  // Unidades como [sigla, nome]. Ex.: [['MRB', 'MARABÁ']]
  UNIDADES: [],
  // Endereços que não interessam (os da própria equipe, por exemplo).
  IGNORAR: [],
  // Quantos dias para trás procurar.
  DIAS: 90,
};

// O Apps Script corta a execução em 6 minutos: para antes e grava o que já leu.
var LIMITE_MS = 4.5 * 60 * 1000;
var MINIMO_NO_ASSUNTO = 3;
var FATIA_DOMINANTE = 0.6;

function levantarEmails() {
  if (!CONFIG.DOMINIOS.length || !CONFIG.UNIDADES.length) {
    throw new Error('Preencha CONFIG.DOMINIOS e CONFIG.UNIDADES no topo do script.');
  }
  var inicio = Date.now();
  var filtro = CONFIG.DOMINIOS.map(function (d) {
    return 'from:' + d + ' OR to:' + d + ' OR cc:' + d;
  }).join(' OR ');
  var busca = '(' + filtro + ') newer_than:' + CONFIG.DIAS + 'd';
  var achados = {};
  var lidas = 0;
  var acabou = false;
  while (!acabou && Date.now() - inicio < LIMITE_MS) {
    var conversas = GmailApp.search(busca, lidas, 50);
    acabou = conversas.length < 50;
    conversas.forEach(function (conversa) {
      conversa.getMessages().forEach(function (mensagem) {
        anotar(achados, mensagem);
      });
    });
    lidas += conversas.length;
  }
  gravarPlanilha(achados, lidas, acabou);
}

function anotar(achados, mensagem) {
  var assunto = unidadesNoAssunto(mensagem.getSubject(), CONFIG.UNIDADES);
  var cabecalhos = [mensagem.getFrom(), mensagem.getTo(), mensagem.getCc()].join(', ');
  var ignorar = CONFIG.IGNORAR.map(function (e) {
    return String(e).trim().toLowerCase();
  });
  var vistos = {};
  enderecos(cabecalhos).forEach(function (contato) {
    var dominio = contato.email.split('@')[1];
    if (vistos[contato.email] || ignorar.indexOf(contato.email) !== -1) return;
    var dasUnidades = CONFIG.DOMINIOS.map(function (d) {
      return String(d).trim().toLowerCase();
    });
    if (dasUnidades.indexOf(dominio) === -1) return;
    vistos[contato.email] = true;
    var item = achados[contato.email] || { nome: '', contato: null, assuntos: {}, total: 0, ultima: 0 };
    item.nome = item.nome || contato.nome;
    var pista = unidadeNoContato(contato.email, contato.nome, CONFIG.UNIDADES);
    // A pista do endereço vale mais que a do nome, que pode ser um sobrenome.
    if (pista.sigla && (!item.contato || pista.como === 'pelo endereço')) item.contato = pista;
    // Assunto com duas unidades não diz de qual é o endereço.
    if (assunto.length === 1) item.assuntos[assunto[0]] = (item.assuntos[assunto[0]] || 0) + 1;
    item.total += 1;
    item.ultima = Math.max(item.ultima, mensagem.getDate().getTime());
    achados[contato.email] = item;
  });
}

/** "Nome" <a@x>, b@y → [{email, nome}] */
function enderecos(texto) {
  var lista = [];
  var padrao = /(?:"([^"]*)"|([^",<>]*))?\s*<([^<>\s]+@[^<>\s]+)>|([^\s,<>"]+@[^\s,<>"]+)/g;
  var achado;
  while ((achado = padrao.exec(String(texto || '')))) {
    lista.push({ email: (achado[3] || achado[4]).toLowerCase(), nome: (achado[1] || achado[2] || '').trim() });
  }
  return lista;
}

function semAcento(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

function soLetras(texto) {
  return semAcento(texto).replace(/[^A-Z0-9]/g, '');
}

/**
 * Nomes de unidade presentes no texto; "NOVA ANDRADINA" não conta também como "ANDRADINA".
 * Nome dividido por duas unidades não identifica nenhuma: aí só a sigla resolve.
 */
function nomesNoTexto(texto, unidades) {
  var resto = soLetras(texto);
  var achadas = [];
  unidades
    .slice()
    .sort(function (a, b) {
      return b[1].length - a[1].length;
    })
    .forEach(function (unidade) {
      var nome = soLetras(unidade[1]);
      var repetido = unidades.filter(function (u) {
        return soLetras(u[1]) === nome;
      }).length > 1;
      if (!nome || repetido || resto.indexOf(nome) === -1) return;
      achadas.push(unidade[0]);
      resto = resto.split(nome).join(' ');
    });
  return achadas;
}

/** Unidade escrita em um texto: pela sigla solta ou, na falta dela, pelo nome. */
function unidadeNoTexto(texto, unidades) {
  var partes = semAcento(texto).split(/[^A-Z0-9]+/);
  var porSigla = unidades.filter(function (u) {
    return partes.indexOf(u[0]) !== -1;
  });
  if (porSigla.length === 1) return porSigla[0][0];
  var porNome = nomesNoTexto(texto, unidades);
  return porNome.length === 1 ? porNome[0] : '';
}

/** Unidade no endereço (antes do @) ou, com menos certeza, no nome do contato. */
function unidadeNoContato(email, nome, unidades) {
  var noEndereco = unidadeNoTexto(email.split('@')[0], unidades);
  if (noEndereco) return { sigla: noEndereco, como: 'pelo endereço' };
  var noNome = unidadeNoTexto(nome, unidades);
  return noNome ? { sigla: noNome, como: 'pelo nome do contato' } : { sigla: '', como: '' };
}

/** No assunto a sigla precisa estar em maiúsculas: "red" ou "sen" soltos são palavras comuns. */
function unidadesNoAssunto(assunto, unidades) {
  var partes = String(assunto || '').split(/[^A-Za-z0-9]+/);
  var porNome = nomesNoTexto(assunto, unidades);
  return unidades
    .map(function (u) {
      return u[0];
    })
    .filter(function (sigla) {
      return partes.indexOf(sigla) !== -1 || porNome.indexOf(sigla) !== -1;
    });
}

function sugerir(item) {
  if (item.contato) return item.contato;
  var siglas = Object.keys(item.assuntos);
  var total = siglas.reduce(function (soma, s) {
    return soma + item.assuntos[s];
  }, 0);
  var melhor = siglas.sort(function (a, b) {
    return item.assuntos[b] - item.assuntos[a];
  })[0];
  var vezes = item.assuntos[melhor] || 0;
  if (vezes < MINIMO_NO_ASSUNTO || vezes / total < FATIA_DOMINANTE) return { sigla: '', como: '' };
  return { sigla: melhor, como: 'pelo assunto (' + vezes + ' de ' + total + ')' };
}

function gravarPlanilha(achados, lidas, completa) {
  var porUnidade = {};
  var linhas = Object.keys(achados)
    .map(function (email) {
      var item = achados[email];
      var palpite = sugerir(item);
      if (palpite.sigla) porUnidade[palpite.sigla] = (porUnidade[palpite.sigla] || []).concat(email);
      return [palpite.sigla, email, item.nome, palpite.como, item.total, new Date(item.ultima)];
    })
    .sort(function (a, b) {
      return String(a[0] || 'zzz').localeCompare(String(b[0] || 'zzz')) || b[4] - a[4];
    });

  var planilha = SpreadsheetApp.create('HAJAN - e-mails das unidades');
  var resumo = planilha.getActiveSheet().setName('Por unidade');
  var tabela = [['Sigla', 'Unidade', 'E-mails (confira antes de copiar)']].concat(
    CONFIG.UNIDADES.map(function (u) {
      return [u[0], u[1], (porUnidade[u[0]] || []).sort().join('; ')];
    }),
  );
  resumo.getRange(1, 1, tabela.length, 3).setValues(tabela);

  var todos = [['Unidade sugerida', 'E-mail', 'Nome', 'Como foi identificado', 'Mensagens', 'Última']].concat(linhas);
  planilha.insertSheet('Todos os endereços').getRange(1, 1, todos.length, 6).setValues(todos);

  console.log(
    linhas.length + ' endereço(s) em ' + lidas + ' conversa(s)' + (completa ? '' : ' (parou no limite de tempo: reduza DIAS)') +
      '. Planilha: ' + planilha.getUrl(),
  );
}
