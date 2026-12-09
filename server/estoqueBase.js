/**
 * Base completa da planilha "Disponibilidade Congelado .xlsb".
 *
 * A aba DISPONIBILIDADE GERAL mostra uma combinação só (uma unidade, uma data). Mas o arquivo guarda
 * por dentro a base inteira da tabela dinâmica (cache): todas as unidades, as datas, congelado e
 * resfriado. É isso que o Excel usa quando alguém troca o filtro. Aqui lemos esse cache direto, no
 * formato binário do .xlsb (BIFF12), sem carregar o arquivo todo na memória.
 *
 * Estrutura do cache (conferida contra os números da aba no arquivo real):
 *  - pivotCacheDefinitionN.bin: um campo por coluna (registro 183, nome no byte 20). Campos com
 *    "itens compartilhados" (registro 189 com quantidade > 0) guardam o valor como índice na lista
 *    de itens; os itens vêm em registros soltos (24/31 texto, 28/21 número, 20 vazio) e em blocos
 *    agrupados (191: tipo, quantidade, valores).
 *  - pivotCacheRecordsN.bin: cada linha é um registro 33 com um valor por campo, na ordem dos campos:
 *    índice (4 bytes) se o campo tem itens compartilhados; número (8 bytes) nas medidas "(Kg)";
 *    texto (tamanho + UTF-16) nos demais.
 */
import { unzipSync } from 'fflate';

const LOCAL_VENDAVEL = 'CB/CB-PROD';
// O arquivo real tem ~110 MB de registros (cache de 22 colunas) e definições de 150–620 KB.
const MAX_BYTES_REGISTROS = 200 * 1024 * 1024;
const MAX_BYTES_DEFINICAO = 8 * 1024 * 1024;
const MAX_DEFINICOES = 10;
const MAX_CAMPOS = 200;
const MAX_LINHAS_LIDAS = 3_000_000;
const MAX_LINHAS_AGREGADAS = 200_000;

const ID = { campo: 183, itensInfo: 189, itensBloco: 191, textoA: 24, textoB: 31, numeroA: 28, numeroB: 21, vazio: 20, linha: 33 };

const erroLayout = (detalhe) => Object.assign(new Error(`layout inesperado no cache da planilha (${detalhe})`), { layout: true });

const normalizar = (valor) =>
  String(valor ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Percorre os registros: id (1 ou 2 bytes) + tamanho (até 4 bytes de 7 bits) + corpo. */
function* registros(buf) {
  let i = 0;
  while (i < buf.length) {
    let id = buf[i++];
    if (id & 0x80) id = (id & 0x7f) | (buf[i++] << 7);
    let tamanho = 0;
    for (let k = 0; k < 4; k += 1) {
      const b = buf[i++];
      tamanho |= (b & 0x7f) << (7 * k);
      if (!(b & 0x80)) break;
    }
    if (i + tamanho > buf.length) throw erroLayout('registro cortado');
    yield { id, corpo: buf.subarray(i, i + tamanho) };
    i += tamanho;
  }
}

const textoWide = (corpo, pos) => {
  const n = corpo.readUInt32LE(pos);
  return { valor: corpo.toString('utf16le', pos + 4, pos + 4 + 2 * n), fim: pos + 4 + 2 * n };
};

function itensDoBloco(corpo) {
  const tipo = corpo.readUInt16LE(0);
  const quantidade = corpo.readUInt32LE(2);
  // cada item ocupa pelo menos 4 bytes (texto: tamanho) ou 8 (número): a contagem declarada tem que caber
  if (quantidade > (corpo.length - 6) / (tipo === 1 ? 8 : 4)) throw erroLayout('quantidade de itens maior que o bloco');
  const itens = [];
  let pos = 6;
  for (let k = 0; k < quantidade; k += 1) {
    if (tipo === 2) {
      const { valor, fim } = textoWide(corpo, pos);
      itens.push(valor);
      pos = fim;
    } else if (tipo === 1) {
      itens.push(corpo.readDoubleLE(pos));
      pos += 8;
    } else throw erroLayout(`bloco de itens tipo ${tipo}`);
  }
  return itens;
}

function lerDefinicao(buf) {
  const campos = [];
  let atual = null;
  for (const { id, corpo } of registros(buf)) {
    if (id === ID.campo) {
      atual = { nome: textoWide(corpo, 20).valor, itens: [], declarados: 0 };
      campos.push(atual);
      if (campos.length > MAX_CAMPOS) throw erroLayout('campos demais');
    } else if (!atual) continue;
    else if (id === ID.itensInfo) atual.declarados = corpo.length >= 6 ? corpo.readUInt32LE(2) : 0;
    else if (id === ID.itensBloco) atual.itens.push(...itensDoBloco(corpo));
    else if (id === ID.textoA || id === ID.textoB) atual.itens.push(textoWide(corpo, 0).valor);
    else if (id === ID.numeroA || id === ID.numeroB) atual.itens.push(corpo.readDoubleLE(0));
    else if (id === ID.vazio) atual.itens.push(null);
  }
  return campos;
}

const isoDeDataBr = (texto) => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(texto ?? '').trim());
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
};

const codigoTexto = (v) => String(v ?? '').trim().replace(/\.0+$/, '');

const NOMES = {
  data: 'data da disponibilidade',
  unidade: 'empresa',
  codigo: 'produto codigo',
  descricao: 'produto descricao',
  local: 'local estoque',
  temperatura: 'produto temperatura',
  disponibilidade: 'disponibilidade (kg)',
  estoquePronto: 'estoque pronto (kg)',
  estoqueChao: 'estoque chao (kg)',
};
const OBRIGATORIOS = ['data', 'unidade', 'codigo', 'descricao', 'local', 'temperatura', 'disponibilidade'];

function posicoes(campos) {
  const nomes = campos.map((c) => normalizar(c.nome));
  const pos = Object.fromEntries(Object.entries(NOMES).map(([chave, nome]) => [chave, nomes.indexOf(nome)]));
  return OBRIGATORIOS.every((chave) => pos[chave] >= 0) ? pos : null;
}

function valorDoCampo(campo, corpo, pos) {
  if (campo.declarados > 0) {
    const indice = corpo.readUInt32LE(pos);
    if (indice >= campo.itens.length) throw erroLayout('índice fora da lista de itens');
    return { valor: campo.itens[indice], fim: pos + 4 };
  }
  if (/\(kg\)/i.test(campo.nome)) return { valor: corpo.readDoubleLE(pos), fim: pos + 8 };
  return textoWide(corpo, pos);
}

function somar(mapa, linha) {
  const chave = `${linha.data}|${linha.unidade}|${linha.temperatura}|${linha.codigo}`;
  const atual = mapa.get(chave);
  if (!atual) {
    if (mapa.size >= MAX_LINHAS_AGREGADAS) throw erroLayout('linhas demais depois de agrupar');
    return mapa.set(chave, linha);
  }
  atual.disponibilidade += linha.disponibilidade;
  atual.estoquePronto += linha.estoquePronto;
  atual.estoqueChao += linha.estoqueChao;
  return mapa;
}

function lerLinhas(buf, campos, pos) {
  const agregado = new Map();
  let lidas = 0;
  for (const { id, corpo } of registros(buf)) {
    if (id !== ID.linha) continue;
    lidas += 1;
    if (lidas > MAX_LINHAS_LIDAS) throw erroLayout('linhas demais no cache');
    let p = 0;
    const valores = [];
    for (const campo of campos) {
      const { valor, fim } = valorDoCampo(campo, corpo, p);
      valores.push(valor);
      p = fim;
    }
    if (p !== corpo.length) throw erroLayout('tamanho da linha');
    if (valores[pos.local] !== LOCAL_VENDAVEL) continue;
    const data = isoDeDataBr(valores[pos.data]);
    const unidade = String(valores[pos.unidade] ?? '').trim();
    if (!data || !unidade) continue;
    const medida = (chave) => (pos[chave] >= 0 ? Number(valores[pos[chave]]) || 0 : 0);
    somar(agregado, {
      data,
      unidade,
      temperatura: String(valores[pos.temperatura] ?? '').trim().toUpperCase(),
      codigo: codigoTexto(valores[pos.codigo]),
      descricao: String(valores[pos.descricao] ?? '').trim(),
      disponibilidade: medida('disponibilidade'),
      estoquePronto: medida('estoquePronto'),
      estoqueChao: medida('estoqueChao'),
    });
  }
  return [...agregado.values()];
}

/**
 * @returns {null | Array<{data: string, unidade: string, temperatura: string, codigo: string,
 *   descricao: string, disponibilidade: number, estoquePronto: number, estoqueChao: number}>}
 *   null quando o arquivo não tem a base da tabela dinâmica; erro `layout` quando tem mas não
 *   dá para ler com segurança.
 */
export function lerBaseEstoque(arquivo) {
  let definicoes;
  try {
    definicoes = unzipSync(new Uint8Array(arquivo), { filter: (f) => /^xl\/pivotCache\/pivotCacheDefinition\d+\.bin$/.test(f.name) && f.originalSize <= MAX_BYTES_DEFINICAO });
  } catch {
    return null;
  }
  const candidatas = Object.entries(definicoes)
    .slice(0, MAX_DEFINICOES)
    .map(([nome, conteudo]) => {
      const campos = lerDefinicao(Buffer.from(conteudo));
      return { nome, campos, pos: posicoes(campos) };
    })
    .filter((c) => c.pos)
    // a base que tem "Estoque Pronto" é a mais completa
    .sort((a, b) => Number(b.pos.estoquePronto >= 0) - Number(a.pos.estoquePronto >= 0));
  for (const { nome, campos, pos } of candidatas.slice(0, 1)) {
    const alvo = nome.replace('pivotCacheDefinition', 'pivotCacheRecords');
    const arquivos = unzipSync(new Uint8Array(arquivo), { filter: (f) => f.name === alvo && f.originalSize <= MAX_BYTES_REGISTROS });
    const registrosBin = arquivos[alvo];
    if (!registrosBin) throw erroLayout('registros do cache ausentes ou grandes demais');
    try {
      return lerLinhas(Buffer.from(registrosBin.buffer, registrosBin.byteOffset, registrosBin.length), campos, pos);
    } catch (erro) {
      if (erro.layout) throw erro;
      throw erroLayout(erro.message);
    }
  }
  return null;
}
