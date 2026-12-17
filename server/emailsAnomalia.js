/**
 * Reconhece, só pelo assunto e pelo remetente, os e-mails de anomalia que interessam à equipe:
 * a CE enviada à JBS, a resposta da JBS à CE e o aviso de anomalia que a própria JBS manda
 * ("ANOMALIA DE ENTREGA ...", "QUEBRA DE PESO ..."). O leitor do Gmail não lê o corpo.
 */
const PREFIXO_RESPOSTA = /^\s*(?:(?:re|res|enc|fw|fwd)\s*:\s*)+/i;
const CE = /\bCE\s*n?[°º.]*\s*(\d{1,6})\s*\/\s*(\d{2})\b/i;
const AVISO_DA_JBS = /anomalia|quebra de peso|falta de (?:peso|caixa|pe[cç]a)|sobra de (?:peso|pe[cç]a)|avaria/i;
const DOMINIOS_DA_JBS = ['friboi.com.br', 'jbs.com.br'];
const NOTA = /(?<![\w-])\d{5,7}(?![\w-])/g;

const enderecoDe = (de) => (/<([^>]+)>/.exec(String(de))?.[1] ?? String(de)).trim().toLowerCase();
const ehDaJbs = (endereco) => DOMINIOS_DA_JBS.some((d) => endereco.endsWith(`@${d}`));
const ehNosso = (endereco, propriaConta) => endereco === String(propriaConta ?? '').trim().toLowerCase() || endereco.startsWith('hajan.rn');

/**
 * @returns {null | { tipo: 'ce_criada' | 'ce_resposta' | 'aviso_jbs', ce: string | null, nfs: string[], assuntoBase: string }}
 */
export function classificarEmail(mensagem, propriaConta = '') {
  const assunto = String(mensagem.assunto ?? '');
  const assuntoBase = assunto.replace(PREFIXO_RESPOSTA, '').replace(/\s+/g, ' ').trim();
  const resposta = PREFIXO_RESPOSTA.test(assunto);
  const endereco = enderecoDe(mensagem.de);
  const nfs = [...new Set(assuntoBase.replace(CE, ' ').match(NOTA) ?? [])];
  const ce = CE.exec(assuntoBase);
  if (ce) {
    const numero = `${Number(ce[1])}/${ce[2]}`;
    if (!resposta) return { tipo: 'ce_criada', ce: numero, nfs, assuntoBase };
    return ehNosso(endereco, propriaConta) ? null : { tipo: 'ce_resposta', ce: numero, nfs, assuntoBase };
  }
  if (ehDaJbs(endereco) && AVISO_DA_JBS.test(assuntoBase)) return { tipo: 'aviso_jbs', ce: null, nfs, assuntoBase };
  return null;
}
