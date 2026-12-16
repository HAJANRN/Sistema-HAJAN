/**
 * O mesmo PDF de pedidos das cargas, lido para montar a PI: aqui entram CNPJ, endereço, preço e
 * vencimento. Nada disto é gravado: serve só para responder a quem enviou o arquivo.
 */
import { paginasDoPdf, textosPorNumero } from './pedidosErp.js';

const OPERACAO_RE = /(\d{1,4}) - S-Carnes-([^\t\n]+)/;
const PEDIDO_MAE = '1857';
const CNPJ_RE = /Distância \(Km\):[^\n]*?(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}|\d{3}\.\d{3}\.\d{3}-\d{2})/;
/** Uma linha por carga, cada uma com a sua entrega, o seu embarque e o seu total. */
const CARGA_RE = /^\d\d (\d\d\/\d\d\/\d{4}) (\d\d\/\d\d\/\d{4})\b/gm;
const ITEM_RE = /^\d\d[ \t]+(\d{1,9})(?!\d)[ \t]*(?![ \t])([^\n]*?)[ \t\n]{0,5}(\d{1,3}(?:\.\d{3}){0,3},\d{3}) (KG|CXS|PC)[ \t]+(\d{1,3}(?:\.\d{3}){0,2},\d{2,5})/gm;
/** Depois do preço vêm o valor estimado (3 casas) e a bonificação (2 casas). */
const VALOR_RE = /(\d{1,3}(?:\.\d{3}){0,3},\d{3})[ \t\n]+\d{1,3}(?:\.\d{3}){0,3},\d{2}\b/;
const TOTAIS_RE = /Líquido:[ \t]*([\d.]+,\d{3})[ \t]*\n([\d.]+,\d{3})[ \t]+[\d.]+,\d{2}/g;
const PARCELA_RE = /^0*(\d{1,3}) [ \t]*[\d,]+ %[^\n]*?\t(\d\d\/\d\d\/\d{4})\t/gm;
const VENCIMENTO_REDESPACHO_RE = /Data de Vencimento - Redespacho[ \t]+(\d{4})-(\d\d)-(\d\d)/;

const numero = (texto) => Number(texto.replace(/\./g, '').replace(',', '.'));
const arred = (v) => Math.round(v * 100) / 100;

function clienteDe(texto) {
  const nome = /Cliente \(Razão Social\):\s*(.*)/.exec(texto)?.[1].trim() ?? '';
  const codigo = /^(\d+)-[^\n]*\nCliente \(Razão Social\)/m.exec(texto)?.[1] ?? '';
  return { codigo, nome };
}

/** Linhas entre "Complemento:" e o cliente, sem a linha "código-nome" que fecha o bloco. */
function enderecoDe(texto) {
  const inicio = texto.indexOf('Complemento:');
  const fim = texto.indexOf('Cliente (Razão Social)');
  if (inicio < 0 || fim <= inicio) return '';
  return texto
    .slice(inicio + 'Complemento:'.length, fim)
    .split('\n')
    .flatMap((linha) => linha.split('\t'))
    .map((campo) => campo.trim())
    .filter((campo) => campo && !/^\d+-/.test(campo))
    .join(', ');
}

function itensDe(texto) {
  const achados = [...texto.matchAll(ITEM_RE)];
  return achados.map((m, indice) => {
    const depois = texto.slice(m.index + m[0].length, achados[indice + 1]?.index ?? texto.length);
    const valor = VALOR_RE.exec(depois)?.[1];
    return {
      codigo: m[1],
      produto: m[2].trim(),
      quantidade: numero(m[3]),
      unidade: m[4],
      preco: numero(m[5]),
      total: valor ? numero(valor) : null,
    };
  });
}

function prazoDe(texto) {
  const parcelas = new Map([...texto.matchAll(PARCELA_RE)].map((m) => [`${m[1]} ${m[2]}`, m]));
  if (parcelas.size) {
    const lista = [...parcelas.values()];
    return `${lista.map((m) => m[1]).join('/')} dias (${lista.map((m) => m[2]).join(', ')})`;
  }
  const redespacho = VENCIMENTO_REDESPACHO_RE.exec(texto);
  return redespacho ? `vence em ${redespacho[3]}/${redespacho[2]}/${redespacho[1]}` : '';
}

function lerPedido(numeroPedido, texto) {
  const [, codigoOperacao = '', operacao = ''] = OPERACAO_RE.exec(texto) ?? [];
  const cargas = [...texto.matchAll(CARGA_RE)];
  const datas = (indice) => [...new Set(cargas.map((m) => m[indice]))].join(', ');
  const { codigo, nome } = clienteDe(texto);
  const itens = itensDe(texto);
  const totais = [...texto.matchAll(TOTAIS_RE)];
  const soma = (indice) => arred(totais.reduce((s, m) => s + numero(m[indice]), 0));
  const totalValor = arred(itens.reduce((soma, i) => soma + (i.total ?? 0), 0));
  const situacao = /Situação:[ \t]*([^\t\n]+)/.exec(texto)?.[1].trim() ?? '';

  const avisos = [];
  if (situacao.startsWith('Bloqueado')) avisos.push(situacao);
  if (!itens.length) avisos.push('nenhum item lido');
  else if (itens.some((i) => i.total == null)) avisos.push('há item sem valor');
  else if (!totais.length || Math.abs(soma(2) - totalValor) > 1) avisos.push('a soma dos itens não bate com o total do pedido');

  return {
    numero: numeroPedido,
    // o PDF corta o nome longo do pedido mãe
    operacao: codigoOperacao === PEDIDO_MAE ? 'Pedido mãe' : operacao.trim().replace(/^Terceiro-/, ''),
    mae: codigoOperacao === PEDIDO_MAE,
    codigo,
    cliente: nome,
    cnpj: CNPJ_RE.exec(texto)?.[1] ?? '',
    endereco: enderecoDe(texto),
    lancamento: /Data Lançamento:[ \t]*(\d\d\/\d\d\/\d{4})/.exec(texto)?.[1] ?? '',
    embarque: datas(2),
    entrega: datas(1),
    itens,
    totalValor,
    totalKg: soma(1),
    prazo: prazoDe(texto),
    avisos,
  };
}

/** @param {string[]} paginas texto de cada página */
export function lerPaginasPi(paginas) {
  return [...textosPorNumero(paginas)].map(([n, texto]) => lerPedido(n, texto));
}

export async function lerPdfPi(arquivo) {
  return lerPaginasPi(await paginasDoPdf(arquivo));
}
