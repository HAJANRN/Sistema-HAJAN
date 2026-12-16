/**
 * Leitor do PDF "PEDIDOS HAJAN DD.MM" (pedidos comerciais do ERP da JBS), um pedido por página
 * (ou por páginas seguidas com o mesmo número). Só sai daqui o que as cargas precisam: nada de
 * CNPJ, telefone ou endereço.
 */
import { PDFParse } from 'pdf-parse';

const NUMERO_RE = /Pedido Comercial - N[ºo°]\s*(\d+)/;
const CLIENTE_RE = /Cliente \(Razão Social\):\s*(.*)/;
const CARGA_RE = /^\d\d (\d\d\/\d\d\/\d{4}) (\d\d\/\d\d\/\d{4})\b/gm;
const ITEM_RE = /^\d\d[ \t]+(\d{1,9})(?!\d)[ \t]*(?![ \t])([^\n]*?)[ \t\n]{0,5}(\d{1,3}(?:\.\d{3}){0,3},\d{3}) KG/gm;
const LIQUIDO_RE = /Líquido:\s*([\d.]+,\d{3})/g;
const IMPRESSO_RE = /^(\d\d)\/(\d\d)\/(\d{4}) (\d\d:\d\d:\d\d)\s*$/m;
const UFS = ['RN', 'PB', 'CE', 'PE'];
/** Quando há complemento extra, a cidade vem sozinha numa linha, longe da UF. */
const CIDADES_CONHECIDAS = ['NATAL', 'PARNAMIRIM', 'MACAIBA', 'EXTREMOZ', 'MOSSORO', 'PATOS'];

/*
 * O texto vem de um arquivo recebido por e-mail: limitar o tamanho das linhas e a quantidade de
 * páginas impede que um PDF malfeito prenda o servidor nas expressões regulares.
 */
const MAX_LINHA = 500;
const MAX_PAGINAS = 2000;
// O arquivo real tem ~430 mil caracteres em 111 páginas.
const MAX_CARACTERES = 3_000_000;
// PDF com data adiantada passaria na frente de todos os próximos: aceita no máximo 2 dias à frente.
const DIAS_A_FRENTE = 2;

const recusar = (mensagem) => Object.assign(new Error(mensagem), { status: 400 });
const numero = (texto) => Number(texto.replace(/\./g, '').replace(',', '.'));
const iso = (dataBr) => dataBr.split('/').reverse().join('-');
const semAcento = (texto) => texto.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase();

function cidadeDe(texto) {
  const inicio = texto.indexOf('Complemento:');
  const fim = texto.indexOf('Cliente (Razão Social)');
  const bloco = inicio >= 0 && fim > inicio ? texto.slice(inicio, fim) : '';
  for (const linha of bloco.split('\n')) {
    const campos = linha.split('\t').map((c) => c.trim());
    if (campos.length > 1 && campos[0] && UFS.includes(campos.at(-1))) return semAcento(campos[0]);
  }
  return bloco.split('\n').map(semAcento).find((linha) => CIDADES_CONHECIDAS.includes(linha)) ?? '';
}

/** Código da filial que vem depois do cabeçalho "Emp. Filial" ("28 - MTZ" = ainda sem unidade). */
function filialDe(texto) {
  const trecho = texto.split(/Emp\. Filial[ \t]*\n/).slice(1).join('\n').split(/\d\d\/\d\d\/\d{4} \d\d:\d\d/)[0];
  return /\b\d{1,4} - ([A-Z]{2,4})\b/.exec(trecho)?.[1] ?? '';
}

function motivoParaConferir({ cargas, itens, liquido, embarque }) {
  if (!embarque) return 'sem data de embarque';
  if (cargas > 1) return 'mais de uma linha de carga no pedido';
  if (!itens.length) return 'nenhum item lido';
  const soma = itens.reduce((total, item) => total + item.kg, 0);
  if (Math.abs(soma - liquido) > 0.5) return 'a soma dos itens não bate com o peso líquido';
  return null;
}

function lerPedido(numeroPedido, texto) {
  const cargas = new Map([...texto.matchAll(CARGA_RE)].map((m) => [`${m[1]} ${m[2]}`, m]));
  const [, entrega, embarque] = cargas.values().next().value ?? [];
  const itens = [...texto.matchAll(ITEM_RE)].map((m) => ({ codigo: m[1], descricao: m[2].trim(), kg: numero(m[3]) }));
  const liquidos = [...texto.matchAll(LIQUIDO_RE)];
  const kg = liquidos.length ? numero(liquidos.at(-1)[1]) : 0;
  const filial = filialDe(texto);
  return {
    numero: numeroPedido,
    cliente: CLIENTE_RE.exec(texto)?.[1].trim() ?? '',
    cidade: cidadeDe(texto),
    embarque: embarque ? iso(embarque) : '',
    entrega: entrega ? iso(entrega) : '',
    filial,
    situacao: filial === 'MTZ' ? 'mtz' : filial ? 'alocado' : 'sem-filial',
    itens,
    kg,
    conferir: motivoParaConferir({ cargas: cargas.size, itens, liquido: kg, embarque }),
  };
}

/** Junta o texto das páginas de cada pedido, com os limites de tamanho. */
export function textosPorNumero(paginas) {
  if (paginas.length > MAX_PAGINAS) throw recusar('o PDF tem páginas demais');
  if (paginas.reduce((total, p) => total + p.length, 0) > MAX_CARACTERES) throw recusar('o PDF tem texto demais');
  const porNumero = new Map();
  for (const pagina of paginas) {
    const texto = String(pagina)
      .split(/\r\n|[\n\r\u2028\u2029]/)
      .filter((linha) => linha.length <= MAX_LINHA && linha.trim())
      .join('\n');
    const achado = NUMERO_RE.exec(texto);
    if (achado) porNumero.set(achado[1], `${porNumero.get(achado[1]) ?? ''}${texto}\n`);
  }
  if (!porNumero.size) throw recusar('o PDF não é o de pedidos HAJAN');
  return porNumero;
}

/** @param {string[]} paginas texto de cada página */
export function lerPaginasPedidos(paginas, hoje = new Date()) {
  const porNumero = textosPorNumero(paginas);

  const impresso = IMPRESSO_RE.exec([...porNumero.values()][0]);
  if (!impresso) throw recusar('o PDF de pedidos está sem a data de impressão');
  const [, dia, mes, ano, hora] = impresso;
  const limite = new Date(hoje.getTime() + DIAS_A_FRENTE * 86_400_000).toISOString().slice(0, 10);
  if (`${ano}-${mes}-${dia}` > limite) throw recusar('a data de impressão do PDF está no futuro');
  const pedidos = [...porNumero].map(([n, texto]) => lerPedido(n, texto));
  // Um cabeçalho solto não basta: sem nenhum pedido com itens e filial, o PDF não substitui a lista.
  if (!pedidos.some((p) => p.filial && p.itens.length)) throw recusar('o PDF não é o de pedidos HAJAN');
  return { impressoEm: `${ano}-${mes}-${dia}T${hora}`, pedidos };
}

/** Texto de cada página do PDF recebido. */
export async function paginasDoPdf(arquivo) {
  if (!Buffer.isBuffer(arquivo) || !arquivo.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
    throw recusar('o arquivo não é um PDF');
  }
  const parser = new PDFParse({ data: new Uint8Array(arquivo) });
  try {
    return (await parser.getText()).pages.map((p) => p.text);
  } catch {
    throw recusar('não consegui abrir o PDF');
  } finally {
    await parser.destroy().catch(() => {});
  }
}

export async function lerPdfPedidos(arquivo) {
  return lerPaginasPedidos(await paginasDoPdf(arquivo));
}
