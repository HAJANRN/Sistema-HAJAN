/**
 * Lê o quadro de reclamação que vem no corpo do e-mail da JBS/CE ("Unidade Origem", "Placa", "Nome motorista"…
 * e a tabela "Peso Total da Falta de Peso" com produto, quebra em kg, total da NF e % de quebra).
 * Só texto de tabela: sem DOM, sem executar nada; o HTML é cortado no tamanho máximo e cada valor é limitado.
 * Nada daqui é confiável por si: quem usa só aplica em campos vazios de uma anomalia já existente.
 */
const MAX_HTML = 400_000;
const MAX_ITENS = 50;
const MAX_TEXTO = 120;

const ENTIDADES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", atilde: 'ã', Atilde: 'Ã', ccedil: 'ç', Ccedil: 'Ç', eacute: 'é', Eacute: 'É', aacute: 'á', Aacute: 'Á', iacute: 'í', oacute: 'ó', Oacute: 'Ó', otilde: 'õ', uacute: 'ú', ecirc: 'ê', acirc: 'â', ocirc: 'ô', ordm: 'º', deg: '°' };

function decodificar(texto) {
  return texto.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (inteiro, nome) => {
    if (nome[0] === '#') {
      const codigo = nome[1].toLowerCase() === 'x' ? parseInt(nome.slice(2), 16) : Number(nome.slice(1));
      return codigo > 0 && codigo < 0x110000 ? String.fromCodePoint(codigo) : ' ';
    }
    return ENTIDADES[nome] ?? ENTIDADES[nome.toLowerCase()] ?? inteiro;
  });
}

const limpar = (html) => decodificar(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

/** Linhas da tabela, cada uma com a lista de células (vazias incluídas, para as colunas continuarem alinhadas). */
function linhasDe(html) {
  const semScript = html.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  return semScript
    .split(/<\/tr\s*>/i)
    .map((trecho) => trecho.split(/<t[dh](?=[\s>])/i).slice(1).map((c) => limpar(c.slice(c.indexOf('>') + 1))))
    .filter((celulas) => celulas.length > 0);
}

/** "1.107,0" → 1107; "0,6%" → 0.6; ilegível → null. */
function numero(texto) {
  const t = String(texto ?? '').replace('%', '').replace(/\s/g, '');
  if (!/^\d{1,3}(\.\d{3})*(,\d+)?$|^\d+(,\d+)?$/.test(t)) return null;
  const valor = Number(t.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(valor) ? valor : null;
}

const CAMPOS = [
  ['unidade', /unidade\s+origem/i],
  ['placa', /placa/i],
  ['motorista', /nome\s+motorista/i],
  ['transportadora', /nome\s+da\s+transportadora/i],
  ['cliente', /nome\s+do\s+cliente/i],
  ['cidade', /cidade\s*\/\s*uf/i],
];

function dadosDoTransporte(linhas) {
  const dados = {};
  for (const celulas of linhas) {
    const [rotulo, ...resto] = celulas;
    const campo = CAMPOS.find(([, padrao]) => padrao.test(rotulo ?? ''));
    const valor = resto.find((c) => c !== '');
    if (!campo || !valor || dados[campo[0]]) continue;
    dados[campo[0]] = campo[0] === 'placa' ? valor.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) : valor.slice(0, MAX_TEXTO);
  }
  return dados;
}

function colunasDe(cabecalho) {
  const achar = (padrao) => cabecalho.findIndex((c) => padrao.test(c));
  return { quebra: achar(/^quebra\s+de\s+peso/i), total: achar(/total\s+nf/i), percentual: achar(/%\s*quebra/i) };
}

function quebraPorProduto(linhas) {
  const inicio = linhas.findIndex((c) => c.some((x) => /^quebra\s+de\s+peso/i.test(x)) && c.some((x) => /total\s+nf/i.test(x)));
  if (inicio < 0) return { itens: [], total: null };
  const col = colunasDe(linhas[inicio]);
  if (col.quebra < 0 || col.total < 0) return { itens: [], total: null };
  const itens = [];
  let total = null;
  for (const celulas of linhas.slice(inicio + 1)) {
    const quebra = numero(celulas[col.quebra]);
    const faturado = numero(celulas[col.total]);
    const percentual = col.percentual >= 0 ? numero(celulas[col.percentual]) : null;
    if (/^peso\s+total/i.test(celulas[0] ?? '')) {
      if (quebra !== null && faturado !== null) total = { quebra_kg: quebra, faturado_kg: faturado, percentual };
      break;
    }
    const produto = (celulas[0] ?? '').slice(0, MAX_TEXTO);
    if (!produto || quebra === null || faturado === null || itens.length >= MAX_ITENS) continue;
    itens.push({ produto, quebra_kg: quebra, faturado_kg: faturado, percentual });
  }
  return { itens, total };
}

/** @returns {null | { placa?, motorista?, transportadora?, unidade?, cliente?, cidade?, itens: object[], total: object | null }} */
export function lerQuadroDoEmail(html) {
  const bruto = String(html ?? '').slice(0, MAX_HTML);
  if (!/<t[dh][\s>]/i.test(bruto)) return null;
  const linhas = linhasDe(bruto);
  const dados = dadosDoTransporte(linhas);
  const { itens, total } = quebraPorProduto(linhas);
  if (Object.keys(dados).length === 0 && itens.length === 0 && !total) return null;
  return { ...dados, itens, total };
}
