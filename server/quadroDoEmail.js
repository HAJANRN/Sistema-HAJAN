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

const MAX_LINHAS = 2000;
const MAX_CELULAS = 30;
const MAX_CELULA = 300;
const NOME_DA_TAG = /^(\/?)([a-z][a-z0-9]*)/i;

const compactar = (texto) => decodificar(texto).replace(/\s+/g, ' ').trim();

/**
 * Linhas da tabela, cada uma com a lista de células (vazias incluídas, para as colunas continuarem alinhadas).
 * Passada única e linear: cada "<" procura o seu ">" com indexOf uma vez e nada volta atrás; conteúdo de
 * script/style é pulado; "<" sem ">" encerra a leitura. Há teto de linhas, células e tamanho por célula.
 */
function linhasDe(html) {
  const minusculo = html.toLowerCase();
  const linhas = [];
  let linha = [];
  let celula = null;
  let i = 0;

  const fecharCelula = () => {
    if (celula === null) return;
    if (linha.length < MAX_CELULAS) linha.push(compactar(celula));
    celula = null;
  };
  const fecharLinha = () => {
    fecharCelula();
    if (linha.length > 0 && linhas.length < MAX_LINHAS) linhas.push(linha);
    linha = [];
  };

  while (i < html.length) {
    const abre = html.indexOf('<', i);
    const fimDoTexto = abre === -1 ? html.length : abre;
    if (celula !== null && celula.length < MAX_CELULA) celula += html.slice(i, Math.min(fimDoTexto, i + MAX_CELULA));
    if (abre === -1) break;
    const fecha = html.indexOf('>', abre);
    if (fecha === -1) break;
    const tag = NOME_DA_TAG.exec(html.slice(abre + 1, Math.min(fecha, abre + 40)));
    i = fecha + 1;
    if (!tag) continue;
    const nome = tag[2].toLowerCase();
    if (!tag[1] && (nome === 'script' || nome === 'style')) {
      const fim = minusculo.indexOf(`</${nome}`, i);
      if (fim === -1) break;
      const depois = html.indexOf('>', fim);
      if (depois === -1) break;
      i = depois + 1;
    } else if (nome === 'td' || nome === 'th') {
      if (tag[1]) fecharCelula();
      else {
        fecharCelula();
        celula = '';
      }
    } else if (nome === 'tr') {
      fecharLinha();
    } else if (celula !== null && celula.length < MAX_CELULA) {
      celula += ' ';
    }
  }
  fecharLinha();
  return linhas;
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

const MAX_INICIO = 300;

/**
 * Começo do texto visível do e-mail (até 300 caracteres), sem tags, script nem style: serve para ver se a
 * resposta abre com "ok". Passada única, mesma regra de segurança do leitor do quadro.
 */
export function inicioDoTexto(html) {
  const bruto = String(html ?? '').slice(0, MAX_HTML);
  const minusculo = bruto.toLowerCase();
  let texto = '';
  let i = 0;
  while (i < bruto.length && texto.length < MAX_INICIO) {
    const abre = bruto.indexOf('<', i);
    texto += `${bruto.slice(i, abre === -1 ? bruto.length : Math.min(abre, i + MAX_INICIO))} `;
    if (abre === -1) break;
    const fecha = bruto.indexOf('>', abre);
    if (fecha === -1) break;
    const tag = NOME_DA_TAG.exec(bruto.slice(abre + 1, Math.min(fecha, abre + 40)));
    i = fecha + 1;
    if (tag && !tag[1] && (tag[2].toLowerCase() === 'script' || tag[2].toLowerCase() === 'style')) {
      const fim = minusculo.indexOf(`</${tag[2].toLowerCase()}`, i);
      const depois = fim === -1 ? -1 : bruto.indexOf('>', fim);
      if (depois === -1) break;
      i = depois + 1;
    }
  }
  return compactar(texto).slice(0, MAX_INICIO);
}
