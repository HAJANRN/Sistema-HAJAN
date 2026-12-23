/**
 * Preenche o modelo "Pedidos - Grandes Contas" (server/modelos/pedidos-grandes-contas.xlsx)
 * com uma venda e devolve o .xlsx pronto para enviar à JBS.
 *
 * O modelo é editado direto no XML da aba para manter a formatação, as larguras e as
 * fórmulas de soma exatamente como no arquivo original. O Excel recalcula tudo ao abrir.
 *
 * Layout: cabeçalho em B3 (embarque) e B4 (empresa); clientes nas colunas J..S
 * (linha 1 terceiro cód, 2 loja, 3 pedido cliente) e pedido mãe em J4; produtos nas
 * linhas 8..66 (B cód JBS, C nome, D preço, E cód unidade, F unidade, G/H amarração,
 * J..S quantidade de cada cliente).
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const MODELO = fileURLToPath(new URL('../modelos/pedidos-grandes-contas.xlsx', import.meta.url));
const ABA = 'xl/worksheets/sheet1.xml';
const COLUNAS_CLIENTE = ['J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S'];
const PRIMEIRA_LINHA = 8;
const ULTIMA_LINHA = 66;
export const MAX_CLIENTES = COLUNAS_CLIENTE.length;
export const MAX_PRODUTOS = ULTIMA_LINHA - PRIMEIRA_LINHA + 1;
/** Estilo da linha de cabeçalho dos clientes (borda e fonte do modelo). */
const ESTILO_CLIENTE = '23';

const escapar = (texto) =>
  String(texto).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const indiceColuna = (letras) => [...letras].reduce((total, letra) => total * 26 + letra.charCodeAt(0) - 64, 0);

/** Data ISO (AAAA-MM-DD) como número de série do Excel. */
export function serialExcel(iso) {
  const [ano, mes, dia] = iso.split('-').map(Number);
  return Math.round((Date.UTC(ano, mes - 1, dia) - Date.UTC(1899, 11, 30)) / 86_400_000);
}

/** Números inteiros (códigos) vão como número, igual ao modelo; o resto vai como texto. */
const comoValor = (valor) => {
  if (valor == null || valor === '') return null;
  if (typeof valor === 'number') return Number.isFinite(valor) && valor !== 0 ? valor : null;
  const texto = String(valor).trim();
  if (!texto) return null;
  return /^\d{1,15}$/.test(texto) ? Number(texto) : texto;
};

function conteudoCelula(ref, estilo, valor) {
  const s = estilo ? ` s="${estilo}"` : '';
  if (valor == null) return `<c r="${ref}"${s}/>`;
  if (typeof valor === 'number') return `<c r="${ref}"${s}><v>${valor}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escapar(valor)}</t></is></c>`;
}

/** Escreve um valor numa célula, mantendo o estilo do modelo; cria a célula se faltar. */
function escrever(xml, ref, valor, estiloPadrao = null) {
  const [, coluna, linha] = ref.match(/^([A-Z]+)(\d+)$/);
  const linhaRe = new RegExp(`(<row r="${linha}"[^>]*>)([\\s\\S]*?)(</row>)`);
  const achada = xml.match(linhaRe);
  if (!achada) throw new Error(`linha ${linha} não existe no modelo`);
  const celulas = achada[2];
  const celulaRe = new RegExp(`<c r="${ref}"(?: s="(\\d+)")?(?: t="[^"]*")?(?:/>|>[\\s\\S]*?</c>)`);
  const existente = celulas.match(celulaRe);
  let novas;
  if (existente) {
    novas = celulas.replace(celulaRe, conteudoCelula(ref, existente[1] ?? estiloPadrao, valor));
  } else {
    if (valor == null) return xml;
    const alvo = indiceColuna(coluna);
    const partes = [...celulas.matchAll(/<c r="([A-Z]+)\d+"[\s\S]*?(?:\/>|<\/c>)/g)];
    const depois = partes.find((p) => indiceColuna(p[1]) > alvo);
    const nova = conteudoCelula(ref, estiloPadrao, valor);
    novas = depois ? celulas.slice(0, depois.index) + nova + celulas.slice(depois.index) : celulas + nova;
  }
  return xml.replace(linhaRe, `$1${novas}$3`);
}

/** Nome do arquivo: "EMPRESA DD-MM.xlsx". */
export function nomeDoArquivo(venda) {
  const [, mes, dia] = String(venda.embarque).split('-');
  const empresa = String(venda.empresa ?? '').trim().replace(/[\\/:*?"<>|]+/g, '-') || 'PEDIDO';
  return `${empresa} ${dia}-${mes}.xlsx`;
}

/** Gera o .xlsx (Buffer) de uma venda já validada. */
export function gerarPlanilha(venda) {
  if (venda.clientes.length > MAX_CLIENTES) throw new Error(`o modelo comporta até ${MAX_CLIENTES} clientes`);
  if (venda.itens.length > MAX_PRODUTOS) throw new Error(`o modelo comporta até ${MAX_PRODUTOS} produtos`);

  const arquivos = unzipSync(fs.readFileSync(MODELO));
  let xml = strFromU8(arquivos[ABA]);

  xml = escrever(xml, 'B3', serialExcel(venda.embarque));
  xml = escrever(xml, 'B4', comoValor(venda.empresa));
  xml = escrever(xml, 'J4', comoValor(venda.pedido_mae), ESTILO_CLIENTE);
  venda.clientes.forEach((cliente, i) => {
    const col = COLUNAS_CLIENTE[i];
    xml = escrever(xml, `${col}1`, comoValor(cliente.terceiro), ESTILO_CLIENTE);
    xml = escrever(xml, `${col}2`, comoValor(cliente.loja), ESTILO_CLIENTE);
    xml = escrever(xml, `${col}3`, comoValor(cliente.pedido_cliente), ESTILO_CLIENTE);
  });
  venda.itens.forEach((item, i) => {
    const linha = PRIMEIRA_LINHA + i;
    xml = escrever(xml, `B${linha}`, comoValor(item.codigo));
    xml = escrever(xml, `C${linha}`, comoValor(item.nome));
    xml = escrever(xml, `D${linha}`, comoValor(item.preco));
    xml = escrever(xml, `E${linha}`, comoValor(item.unidade_cod));
    xml = escrever(xml, `F${linha}`, comoValor(item.unidade));
    xml = escrever(xml, `G${linha}`, comoValor(item.min));
    xml = escrever(xml, `H${linha}`, comoValor(item.max));
    item.qtds.forEach((qtd, c) => {
      xml = escrever(xml, `${COLUNAS_CLIENTE[c]}${linha}`, comoValor(qtd));
    });
  });

  return Buffer.from(zipSync({ ...arquivos, [ABA]: strToU8(xml) }, { level: 6 }));
}
