/**
 * Textos dos avisos de anomalia: os que nascem das mudanças feitas na tela (anomalia criada, CE enviada,
 * resposta da JBS...) e os que nascem dos e-mails lidos no Gmail. Todas as equipes recebem.
 */
import { classificarEmail, ehAprovacao, okDaJbs, remetenteAutenticado } from '../anomalias/emailsAnomalia.js';
import { inicioDoTexto, lerQuadroDoEmail } from '../email/quadroDoEmail.js';

const EQUIPES = ['administracao', 'ti', 'logistica', 'vendas'];
const ROTA = 'anomalias';

const TITULO_DA_ETAPA = {
  aviso: 'Anomalia criada',
  ce_enviada: 'CE enviada à JBS',
  ra_recebida: 'JBS respondeu (RA recebida)',
  ap_recebida: 'AP recebida',
  desconto_solicitado: 'Desconto solicitado',
  boleto_enviado: 'Boleto enviado',
  encerrada: 'Anomalia encerrada',
};

const linhas = (...partes) => partes.filter(Boolean).join('\n');

/** `etapa` é a etapa que a anomalia acabou de ganhar ('aviso' = criada agora). */
export function avisoDaAnomalia(anomalia, etapa = anomalia.etapa) {
  const titulo = TITULO_DA_ETAPA[etapa];
  if (!titulo) return null;
  const peso = anomalia.peso_faltante ? `${anomalia.peso_faltante.toLocaleString('pt-BR')} kg faltando` : '';
  return {
    titulo: `${titulo}: NF ${anomalia.nf}`,
    mensagem: linhas(anomalia.cliente, anomalia.ce ? `CE ${anomalia.ce}` : '', etapa === 'aviso' ? peso : ''),
    equipes: EQUIPES,
    rota: ROTA,
  };
}

const TITULO_DO_EMAIL = {
  ce_criada: (c) => `CE ${c.ce} enviada`,
  ce_resposta: (c) => `JBS respondeu a CE ${c.ce}`,
  aviso_jbs: () => 'JBS avisou uma anomalia',
};

/**
 * @param achadas anomalias do sistema que batem com a CE ou com as NFs do assunto
 * @returns aviso com `chave` (um por mensagem; o aviso da JBS, um por assunto) ou null se o e-mail não interessa
 */
export function avisoDoEmail(mensagem, classe, achadas = [], criadas = []) {
  if (!classe) return null;
  const nfs = classe.nfs.length ? `NF ${classe.nfs.join(', ')}` : '';
  const cadastrada = criadas.length ? `Cadastrada em Anomalias: ${criadas.map((a) => `NF ${a.nf}`).join(', ')}` : '';
  const doSistema = achadas.length
    ? `${cadastrada ? `${cadastrada}\n` : ''}Anomalia no sistema: ${achadas.map((a) => `NF ${a.nf} (${a.cliente})`).join('; ')}`
    : classe.tipo === 'aviso_jbs'
      ? 'Ainda não cadastrada em Anomalias'
      : '';
  const chave =
    classe.tipo === 'aviso_jbs'
      ? `anomalia-aviso-jbs-${classe.assuntoBase.toLowerCase()}`
      : `anomalia-${classe.tipo}-${mensagem.chave}`;
  return {
    titulo: TITULO_DO_EMAIL[classe.tipo](classe),
    mensagem: linhas(classe.assuntoBase, nfs, doSistema),
    chave,
    equipes: EQUIPES,
    rota: ROTA,
  };
}

/**
 * Função que o leitor do Gmail chama a cada mensagem nova.
 * `listarAnomalias()` devolve as anomalias abertas do sistema para ligar o e-mail a elas.
 */
const CADASTRAM = new Set(['aviso_jbs', 'ce_criada', 'ce_resposta']);

/** Cadastra a anomalia do e-mail; um erro aqui nunca impede o aviso. */
function cadastrar(registrar, classe, mensagem) {
  // cadastrar altera dados: exige remetente autenticado pelo Gmail (o "De" sozinho é forjável)
  if (!registrar || !CADASTRAM.has(classe.tipo) || !remetenteAutenticado(mensagem)) return [];
  try {
    return registrar({
      nfs: classe.nfs,
      tipo: classe.tipoAnomalia,
      assumido: classe.tipoAssumido,
      ce: classe.ce,
      soCompletar: classe.tipo === 'ce_resposta',
      em: mensagem.recebidaEm,
      assunto: classe.assuntoBase,
      quadro: mensagem.corpoHtml ? lerQuadroDoEmail(mensagem.corpoHtml) : null,
    })
      .filter((r) => r.criada)
      .map((r) => r.anomalia);
  } catch (erro) {
    console.error('anomalia do e-mail:', erro);
    return [];
  }
}

/** Aviso de que a JBS deu o ok a uma anomalia (um por anomalia). */
function avisoDoOk(anomalia) {
  return {
    titulo: `Ok da JBS recebido: NF ${anomalia.nf}`,
    mensagem: linhas(anomalia.cliente, 'Já pode fazer a CE.'),
    chave: `anomalia-ok-jbs-${anomalia.id}`,
    equipes: EQUIPES,
    rota: ROTA,
  };
}

/**
 * Marca o ok da JBS: resposta autenticada da JBS, citando a NF, cujo texto começa com uma aprovação ("ok").
 * Sem o corpo do e-mail não dá para saber, então não marca. Um erro aqui nunca impede os outros avisos.
 */
function marcarOk(registrarOk, propriaConta, mensagem) {
  const ok = registrarOk && mensagem.corpoHtml ? okDaJbs(mensagem, propriaConta) : null;
  if (!ok || !ehAprovacao(inicioDoTexto(mensagem.corpoHtml))) return [];
  try {
    return registrarOk({ nfs: ok.nfs, em: mensagem.recebidaEm }).map(avisoDoOk);
  } catch (erro) {
    console.error('ok da JBS:', erro);
    return [];
  }
}

export function criarAoReceber({ propriaConta, equipe = [], listarAnomalias, registrar, registrarOk }) {
  const comCorpoLido = new Set();
  const achadasDe = (classe) =>
    listarAnomalias().filter(
      (a) => (classe.ce && a.ce && a.ce.replace(/\s/g, '') === classe.ce) || classe.nfs.includes(String(a.nf)),
    );
  const semDados = (a) => a.peso_faltante == null || !a.itens_ce?.length;
  /** Resposta da JBS a uma anomalia ainda em Aviso sem ok: o corpo diz se é o "ok". */
  const querCorpoParaOk = (mensagem) => {
    const ok = registrarOk ? okDaJbs(mensagem, propriaConta) : null;
    if (!ok) return false;
    return listarAnomalias().some((a) => a.etapa === 'aviso' && !a.ok_jbs_em && ok.nfs.includes(String(a.nf)));
  };

  const aoReceber = (mensagem) => {
    const avisosDoOk = marcarOk(registrarOk, propriaConta, mensagem);
    const classe = classificarEmail(mensagem, propriaConta, equipe);
    if (mensagem.corpoHtml != null) comCorpoLido.add(mensagem.chave);
    const criadas = classe ? cadastrar(registrar, classe, mensagem) : [];
    const avisoDoEmailLido = classe ? avisoDoEmail(mensagem, classe, achadasDe(classe), criadas) : null;
    const avisos = [avisoDoEmailLido, ...avisosDoOk].filter(Boolean);
    if (avisos.length === 0) return null;
    return avisos.length === 1 ? avisos[0] : avisos;
  };

  /** Vale baixar o corpo? Só e-mail autenticado de uma única NF, cuja anomalia ainda não tem os dados do quadro. */
  aoReceber.querCorpo = (mensagem) => {
    if (comCorpoLido.has(mensagem.chave)) return false;
    if (querCorpoParaOk(mensagem)) return true;
    if (!registrar) return false;
    const classe = classificarEmail(mensagem, propriaConta, equipe);
    if (!classe || !CADASTRAM.has(classe.tipo) || classe.nfs.length !== 1 || !remetenteAutenticado(mensagem)) return false;
    const achadas = achadasDe(classe).filter((a) => String(a.nf) === classe.nfs[0]);
    return achadas.length === 0 || achadas.some(semDados);
  };
  return aoReceber;
}
