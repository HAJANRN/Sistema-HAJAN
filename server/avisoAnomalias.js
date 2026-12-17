/**
 * Textos dos avisos de anomalia: os que nascem das mudanças feitas na tela (anomalia criada, CE enviada,
 * resposta da JBS...) e os que nascem dos e-mails lidos no Gmail. Todas as equipes recebem.
 */
import { classificarEmail } from './emailsAnomalia.js';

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
export function avisoDoEmail(mensagem, classe, achadas = []) {
  if (!classe) return null;
  const nfs = classe.nfs.length ? `NF ${classe.nfs.join(', ')}` : '';
  const doSistema = achadas.length
    ? `Anomalia no sistema: ${achadas.map((a) => `NF ${a.nf} (${a.cliente})`).join('; ')}`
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
export function criarAoReceber({ propriaConta, equipe = [], listarAnomalias }) {
  return (mensagem) => {
    const classe = classificarEmail(mensagem, propriaConta, equipe);
    if (!classe) return null;
    const achadas = listarAnomalias().filter(
      (a) => (classe.ce && a.ce && a.ce.replace(/\s/g, '') === classe.ce) || classe.nfs.includes(String(a.nf)),
    );
    return avisoDoEmail(mensagem, classe, achadas);
  };
}
