/**
 * Reconhece, só pelo assunto e pelo remetente, os e-mails de anomalia que interessam à equipe:
 * a CE enviada à JBS, a resposta da JBS à CE e o aviso de anomalia que a própria JBS manda
 * ("ANOMALIA DE ENTREGA ...", "QUEBRA DE PESO ..."). O leitor do Gmail não lê o corpo.
 */
const PREFIXO_RESPOSTA = /^\s*(?:(?:re|res|enc|fw|fwd)\s*:\s*)+/i;
const CE = /\bCE\s*n?[°º.]*\s*(\d{1,6})\s*\/\s*(\d{2})\b/i;
const AVISO_DA_JBS = /anomalia|quebra de peso|falta de (?:peso|caixa|pe[cç]a)|sobra de (?:peso|pe[cç]a)|avaria/i;
const DOMINIOS_DA_JBS = ['friboi.com.br', 'jbs.com.br'];
/** "RA: 3471112" é o número da resposta da JBS, não de uma nota. */
const RA = /\bRA\s*:?\s*\d+/gi;
const NOTA = /(?<![\w-])\d{5,7}(?![\w-])/g;

const tipoDaAnomalia = (assunto) => {
  const { tipo, assumido } = tipoDoAssunto(assunto);
  return { tipoAnomalia: tipo, tipoAssumido: assumido };
};

const enderecoDe = (de) => (/<([^>]+)>/.exec(String(de))?.[1] ?? String(de)).trim().toLowerCase();
const ENDERECO = /^[a-z0-9._%+'-]+@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/;
/** Domínio do endereço, lido por uma regra só; endereço com aspas, mais de um "@" ou nome estranho dá null. */
const dominioDe = (endereco) => ENDERECO.exec(endereco)?.[1] ?? null;
const ehDaJbs = (endereco) => DOMINIOS_DA_JBS.includes(dominioDe(endereco) ?? '');
/** A própria caixa ou uma conta da equipe (endereço inteiro ou "@dominio"); nunca por prefixo do nome. */
const ehNosso = (endereco, propriaConta, equipe) =>
  [propriaConta, ...equipe].some((item) => {
    const alvo = String(item ?? '').trim().toLowerCase();
    return Boolean(alvo) && (endereco === alvo || (alvo.startsWith('@') && endereco.endsWith(alvo)));
  });

const TIPOS_DO_ASSUNTO = [
  [/quebra de peso|falta de peso/i, 'quebra_peso'],
  [/falta de (?:caixa|pe[cç]a)|troca/i, 'troca_falta_peca'],
  [/sobra de peso/i, 'sobra_peso'],
  [/sobra de pe[cç]a/i, 'sobra_peca'],
  [/qualidade|avaria/i, 'qualidade'],
  [/validade|vencid/i, 'validade'],
];

/** Tipo da anomalia pelo assunto; sem palavra-chave assume quebra de peso (e avisa que foi suposição). */
export function tipoDoAssunto(assunto) {
  const achado = TIPOS_DO_ASSUNTO.find(([regra]) => regra.test(String(assunto ?? '')));
  return achado ? { tipo: achado[1], assumido: false } : { tipo: 'quebra_peso', assumido: true };
}

/**
 * Cada tipo exige o remetente esperado; o leitor só vê o cabeçalho "De" (sem DKIM/DMARC), então isto reduz
 * mas não elimina o risco de remetente forjado.
 * @returns {null | { tipo: 'ce_criada' | 'ce_resposta' | 'aviso_jbs', ce: string | null, nfs: string[], assuntoBase: string }}
 */
export function classificarEmail(mensagem, propriaConta = '', equipe = []) {
  const assunto = String(mensagem.assunto ?? '');
  const assuntoBase = assunto.replace(PREFIXO_RESPOSTA, '').replace(/\s+/g, ' ').trim();
  const resposta = PREFIXO_RESPOSTA.test(assunto);
  const endereco = enderecoDe(mensagem.de);
  const nfs = [...new Set(assuntoBase.replace(CE, ' ').replace(RA, ' ').match(NOTA) ?? [])];
  const ce = CE.exec(assuntoBase);
  if (ce) {
    const numero = `${Number(ce[1])}/${ce[2]}`;
    // quem pode ter mandado: CE só da equipe, resposta só da JBS (o resto é assunto copiado por alguém de fora)
    const base = { ce: numero, nfs, assuntoBase, ...tipoDaAnomalia(assuntoBase) };
    if (!resposta) return ehNosso(endereco, propriaConta, equipe) ? { tipo: 'ce_criada', ...base } : null;
    return ehDaJbs(endereco) ? { tipo: 'ce_resposta', ...base } : null;
  }
  if (ehDaJbs(endereco) && AVISO_DA_JBS.test(assuntoBase)) return { tipo: 'aviso_jbs', ce: null, nfs, assuntoBase, ...tipoDaAnomalia(assuntoBase) };
  return null;
}

const SERVIDOR_DE_CONFIANCA = 'mx.google.com';

/** Cabeçalhos "Authentication-Results" do bloco, na ordem em que aparecem (de cima para baixo), já sem quebras de linha. */
function resultadosDeAutenticacao(bloco) {
  return String(bloco ?? '')
    .replace(/\r?\n[ \t]+/g, ' ')
    .split(/\r?\n/)
    .map((linha) => /^authentication-results:\s*(.*)$/i.exec(linha)?.[1])
    .filter((valor) => valor !== undefined);
}

/**
 * Tira comentários (aninhados, entre parênteses) e textos entre aspas (RFC 8601), que podem trazer ";" ou
 * "método=resultado" escritos por quem mandou. Parênteses ou aspas sem fechar invalidam o cabeçalho (null).
 */
function semComentariosEAspas(texto) {
  let saida = '';
  let profundidade = 0;
  let emAspas = false;
  for (let i = 0; i < texto.length; i += 1) {
    const ch = texto[i];
    if (ch === '\\' && (profundidade > 0 || emAspas)) {
      i += 1;
    } else if (emAspas) {
      if (ch === '"') emAspas = false;
    } else if (ch === '"' && profundidade === 0) {
      emAspas = true;
      saida += ' ';
    } else if (ch === '(') {
      profundidade += 1;
    } else if (ch === ')' && profundidade > 0) {
      profundidade -= 1;
      if (profundidade === 0) saida += ' ';
    } else if (profundidade === 0) {
      saida += ch;
    }
  }
  return profundidade === 0 && !emAspas ? saida : null;
}

/** Cláusula "método=resultado chave=valor ...": o método é o primeiro item; devolve também as chaves que vêm depois dele. */
function lerClausula(clausula) {
  const [metodo, ...resto] = clausula.trim().split(/\s+/);
  const [nome, resultado, ...sobra] = String(metodo).split('=');
  if (!nome || !resultado || sobra.length) return null;
  const propriedades = Object.fromEntries(
    resto.filter((parte) => parte.includes('=')).map((parte) => [parte.slice(0, parte.indexOf('=')), parte.slice(parte.indexOf('=') + 1)]),
  );
  return { nome, resultado, propriedades };
}

const mesmoDominioOuSubdominio = (assinante, dominio) => assinante === dominio || assinante.endsWith(`.${dominio}`);

/**
 * O remetente passou na autenticação do Gmail? Só vale o cabeçalho mais de cima, e só se foi escrito pelo
 * próprio Gmail (mx.google.com): um golpista pode colocar um "Authentication-Results" falso, mas ele fica
 * abaixo do do Gmail. Dentro dele, uma cláusula precisa dizer dmarc=pass com header.from igual ao domínio
 * do "De", ou dkim=pass assinado por esse domínio (ou subdomínio). Sem o cabeçalho a mensagem não é
 * confiável: pode avisar, mas não alterar dados.
 */
export function remetenteAutenticado(mensagem) {
  const dominio = dominioDe(enderecoDe(mensagem.de));
  const [topo] = resultadosDeAutenticacao(mensagem.autenticacao);
  if (!dominio || !topo) return false;
  const limpo = semComentariosEAspas(topo.toLowerCase());
  if (limpo === null) return false;
  const [servidor, ...textos] = limpo.split(';');
  if (servidor.trim().split(/\s+/)[0] !== SERVIDOR_DE_CONFIANCA) return false;
  const clausulas = textos.map(lerClausula).filter(Boolean);
  // um dmarc reprovado vale mais que qualquer outra cláusula aprovada
  if (clausulas.some((x) => x.nome === 'dmarc' && x.resultado !== 'pass')) return false;
  return clausulas.some(({ nome, resultado, propriedades: p }) => {
    if (resultado !== 'pass') return false;
    if (nome === 'dmarc') return p['header.from'] === dominio;
    if (nome === 'dkim') {
      const assinante = String(p['header.d'] ?? p['header.i'] ?? '').replace(/^@/, '').replace(/^.*@/, '');
      return Boolean(assinante) && mesmoDominioOuSubdominio(assinante, dominio);
    }
    return false;
  });
}

const RESPOSTA = /^\s*(?:re|res)\s*:/i;
const SAUDACAO = '(?:(?:ol[aá]|oi|prezados?|bom dia|boa tarde|boa noite|pessoal|time)[,!.\\s]*)*';
const APROVACAO = new RegExp(`^${SAUDACAO}(?:ok|de acordo|autorizad[oa]|aprovad[oa]|liberad[oa]|pode(?:m)? (?:seguir|abrir|fazer|enviar|emitir))(?![\\p{L}\\d])`, 'iu');
const RESSALVA = /\b(mas|por[eé]m|n[aã]o)\b/i;

/** O começo da resposta é uma aprovação ("ok", "de acordo"...) sem ressalva? "Algum retorno?" não é. */
export function ehAprovacao(inicioDoTexto) {
  const t = String(inicioDoTexto ?? '').trim().slice(0, 80);
  return APROVACAO.test(t) && !RESSALVA.test(t);
}

/**
 * Resposta (RE/RES) de remetente da JBS, autenticado pelo Gmail, que cita pelo menos uma NF no assunto: pode ser
 * o "ok" da JBS para a CE. Se é mesmo um ok, quem decide é o texto da resposta (ehAprovacao) e o cadastro, que
 * só marca anomalia em Aviso. @returns {null | { nfs: string[] }}
 */
export function okDaJbs(mensagem, propriaConta = '') {
  const endereco = enderecoDe(mensagem.de);
  const assunto = String(mensagem.assunto ?? '');
  if (!RESPOSTA.test(assunto)) return null;
  if (endereco === String(propriaConta).trim().toLowerCase() || !ehDaJbs(endereco) || !remetenteAutenticado(mensagem)) return null;
  const nfs = [...new Set(assunto.replace(CE, ' ').replace(RA, ' ').match(NOTA) ?? [])];
  return nfs.length ? { nfs } : null;
}
