/**
 * Leitor da planilha "Disponibilidade Congelado DD-MM.xlsb" que chega por e-mail.
 * Só a aba DISPONIBILIDADE GERAL interessa: data, unidade e uma linha por produto.
 */
import XLSX from 'xlsx';
import { lerBaseEstoque } from './estoqueBase.js';

const ABA = 'disponibilidade geral';
// A aba real tem ~1.900 linhas e 8 colunas úteis: acima disso o arquivo não é o esperado.
const MAX_LINHAS = 20_000;
const MAX_COLUNAS = 60;
// Data digitada errada (ex.: ano 2030) travaria a "mais recente": aceita no máximo 2 dias à frente.
const DIAS_A_FRENTE = 2;

const COLUNAS = {
  descricao: 'descricao produto',
  disponibilidade: 'disponibilidade',
  estoquePronto: 'estoque pronto',
  carteiraAlocada: 'carteira alocada',
  reprocesso: 'reprocesso',
  producaoPrevista: 'prod. prev sem atual',
};

const recusar = (mensagem) => Object.assign(new Error(mensagem), { status: 400 });

/** Sem acento, caixa baixa e espaços únicos: "Estoque Chão (Kg)" casa com "estoque chao (kg)". */
const normalizar = (valor) =>
  String(valor ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const numero = (valor) => {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
  const texto = String(valor ?? '').trim();
  if (!texto) return 0;
  const n = Number(texto.includes(',') ? texto.replace(/\./g, '').replace(',', '.') : texto);
  return Number.isFinite(n) ? n : 0;
};

const codigoTexto = (valor) => String(valor ?? '').trim().replace(/\.0+$/, '');

function dataIso(valor) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(valor ?? '').trim());
  if (!m) return null;
  const [dia, mes, ano] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  if (data.getUTCFullYear() !== ano || data.getUTCMonth() !== mes - 1 || data.getUTCDate() !== dia) return null;
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

/**
 * O arquivo real tem ~14 MB de tabelas dinâmicas de apoio: ler só os nomes das abas e depois apenas a
 * aba geral evita carregar tudo na memória do servidor.
 */
function abrirAbaGeral(arquivo) {
  if (!Buffer.isBuffer(arquivo) || arquivo.length === 0) throw recusar('arquivo vazio');
  try {
    const nomes = XLSX.read(arquivo, { type: 'buffer', bookSheets: true }).SheetNames;
    const nomeAba = nomes.find((nome) => normalizar(nome) === ABA);
    if (!nomeAba) throw recusar('a planilha não tem a aba DISPONIBILIDADE GERAL');
    // sheetRows limita a leitura; '!fullref' guarda o tamanho original para podermos recusar.
    const aba = XLSX.read(arquivo, { type: 'buffer', sheets: nomeAba, sheetRows: MAX_LINHAS + 1 }).Sheets[nomeAba];
    const dimensao = aba?.['!fullref'] ?? aba?.['!ref'];
    const area = dimensao ? XLSX.utils.decode_range(dimensao) : null;
    if (area && (area.e.r - area.s.r + 1 > MAX_LINHAS || area.e.c - area.s.c + 1 > MAX_COLUNAS)) {
      throw recusar('a aba DISPONIBILIDADE GERAL é grande demais para ser a planilha de estoque');
    }
    return aba;
  } catch (erro) {
    if (erro.status) throw erro;
    throw recusar('o arquivo não é uma planilha do Excel');
  }
}

/** @returns {{ data: string, unidade: string, itens: object[] }} */
export function lerPlanilhaEstoque(arquivo, hoje = new Date()) {
  const linhas = XLSX.utils.sheet_to_json(abrirAbaGeral(arquivo), { header: 1, defval: null, raw: true });

  let data = null;
  let unidade = '';
  let cabecalho = -1;
  for (let i = 0; i < linhas.length && cabecalho < 0; i += 1) {
    const rotulo = normalizar(linhas[i][0]);
    if (rotulo === 'data da disponibilidade') data = dataIso(linhas[i][1]);
    else if (rotulo === 'empresa') unidade = String(linhas[i][1] ?? '').trim();
    else if (rotulo.startsWith('produto c')) cabecalho = i;
  }
  if (cabecalho < 0) throw recusar('não achei a linha de títulos (Produto Código) na aba');
  if (!data) throw recusar('a data da disponibilidade está ausente ou inválida');
  const limite = new Date(hoje.getTime() + DIAS_A_FRENTE * 86_400_000).toISOString().slice(0, 10);
  if (data > limite) throw recusar('a data da disponibilidade está no futuro');

  const posicoes = linhas[cabecalho].map(normalizar);
  const coluna = Object.fromEntries(Object.entries(COLUNAS).map(([chave, titulo]) => [chave, posicoes.indexOf(titulo)]));
  if (coluna.descricao < 0 || coluna.disponibilidade < 0) throw recusar('faltam as colunas Descrição e Disponibilidade');
  const valor = (linha, chave) => (coluna[chave] >= 0 ? linha[coluna[chave]] : null);

  const itens = [];
  for (const linha of linhas.slice(cabecalho + 1)) {
    const codigo = codigoTexto(linha[0]);
    if (!codigo || normalizar(codigo) === 'total geral') break;
    itens.push({
      codigo,
      descricao: String(valor(linha, 'descricao') ?? '').trim(),
      disponibilidade: numero(valor(linha, 'disponibilidade')),
      estoquePronto: numero(valor(linha, 'estoquePronto')),
      carteiraAlocada: numero(valor(linha, 'carteiraAlocada')),
      reprocesso: numero(valor(linha, 'reprocesso')),
      producaoPrevista: numero(valor(linha, 'producaoPrevista')),
    });
  }
  return { data, unidade, itens };
}

/**
 * Lê a planilha inteira: a data vem da aba (validada, como sempre) e as linhas vêm da base completa
 * da tabela dinâmica (todas as unidades, datas e temperaturas). Sem essa base — ou se o formato dela
 * não for reconhecido — usa só o que a aba mostra (uma unidade, congelado).
 * @returns {{ data: string, linhas: object[], origem: 'base' | 'aba' }}
 */
export function lerEstoque(arquivo, hoje = new Date(), { base = lerBaseEstoque } = {}) {
  const aba = lerPlanilhaEstoque(arquivo, hoje);
  let linhas = null;
  try {
    linhas = base(arquivo);
  } catch (erro) {
    console.warn('estoque: não consegui ler a base completa, usando só a aba:', erro.message);
  }
  if (linhas?.length) return { data: aba.data, linhas, origem: 'base' };
  return {
    data: aba.data,
    origem: 'aba',
    linhas: aba.itens.map((i) => ({
      data: aba.data,
      unidade: aba.unidade || 'AFT',
      temperatura: 'CONGELADO',
      codigo: i.codigo,
      descricao: i.descricao,
      disponibilidade: i.disponibilidade,
      estoquePronto: i.estoquePronto,
      estoqueChao: 0,
    })),
  };
}
