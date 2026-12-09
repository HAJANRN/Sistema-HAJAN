/**
 * Tabela de preços da semana ("TABELA DE PREÇOS - ATACADO RN/PB", aba NE): uma linha por produto
 * com PRODUTO CÓDIGO, PREÇO COMERCIAL e PREÇO RÉGUA. O código é o mesmo do estoque. A vigência vem
 * escrita numa das primeiras linhas ("Vigencia: 03 a 07/11", sem ano).
 */
import XLSX from 'xlsx';

const ABA = 'ne';
const MAX_LINHAS = 20_000;
const DIAS_A_FRENTE = 60;

const recusar = (mensagem) => Object.assign(new Error(mensagem), { status: 400 });

const normalizar = (valor) =>
  String(valor ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const numero = (valor) => {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  const texto = String(valor ?? '').trim();
  if (!texto) return null;
  const n = Number(texto.includes(',') ? texto.replace(/\./g, '').replace(',', '.') : texto);
  return Number.isFinite(n) ? n : null;
};

/** "Vigencia: 03 a 07/11" → fim da vigência (AAAA-MM-DD); o ano é o que deixa a data perto de hoje. */
function validaAteDaVigencia(texto, hoje) {
  const m = /(\d{1,2})(?:\/(\d{1,2}))?\s*a\s*(\d{1,2})\/(\d{1,2})/i.exec(String(texto ?? ''));
  if (!m) return null;
  const [dia, mes] = [Number(m[3]), Number(m[4])];
  let ano = hoje.getUTCFullYear();
  const montar = (a) => new Date(Date.UTC(a, mes - 1, dia));
  if (montar(ano).getTime() > hoje.getTime() + DIAS_A_FRENTE * 86_400_000) ano -= 1;
  const data = montar(ano);
  if (data.getUTCMonth() !== mes - 1 || data.getUTCDate() !== dia) return null;
  return data.toISOString().slice(0, 10);
}

function abrirAba(arquivo) {
  if (!Buffer.isBuffer(arquivo) || arquivo.length === 0) throw recusar('arquivo vazio');
  try {
    const nomes = XLSX.read(arquivo, { type: 'buffer', bookSheets: true }).SheetNames;
    const nome = nomes.find((n) => normalizar(n) === ABA);
    if (!nome) throw recusar('a tabela não tem a aba NE');
    return XLSX.read(arquivo, { type: 'buffer', sheets: nome, sheetRows: MAX_LINHAS + 1 }).Sheets[nome];
  } catch (erro) {
    if (erro.status) throw erro;
    throw recusar('o arquivo não é uma planilha do Excel');
  }
}

/** @returns {{ vigencia: string, validaAte: string | null, itens: { codigo: string, comercial: number, regua: number | null }[] }} */
export function lerTabelaPrecos(arquivo, hoje = new Date()) {
  const linhas = XLSX.utils.sheet_to_json(abrirAba(arquivo), { header: 1, defval: null, raw: true });
  let vigencia = '';
  let cabecalho = -1;
  for (let i = 0; i < linhas.length && cabecalho < 0; i += 1) {
    const rotulo = normalizar(linhas[i][0]);
    if (rotulo.startsWith('vigencia')) vigencia = String(linhas[i][0]).trim();
    else if (rotulo.startsWith('produto codigo')) cabecalho = i;
  }
  if (cabecalho < 0) throw recusar('não achei a linha de títulos (PRODUTO CÓDIGO) na aba NE');
  const titulos = linhas[cabecalho].map(normalizar);
  const colComercial = titulos.indexOf('preco comercial');
  const colRegua = titulos.indexOf('preco regua');
  if (colComercial < 0) throw recusar('faltam as colunas de preço (PREÇO COMERCIAL)');

  const itens = [];
  for (const linha of linhas.slice(cabecalho + 1)) {
    if (typeof linha[0] !== 'number') continue;
    const comercial = numero(linha[colComercial]);
    if (comercial === null || comercial <= 0) continue;
    itens.push({ codigo: String(linha[0]), comercial, regua: colRegua >= 0 ? numero(linha[colRegua]) : null });
  }
  if (!itens.length) throw recusar('a tabela não tem nenhum produto com preço');
  return { vigencia, validaAte: validaAteDaVigencia(vigencia, hoje), itens };
}
