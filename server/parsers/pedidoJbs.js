/**
 * Leitura do relatório "Pedido Comercial" (JBS) em PDF, sem dependências externas.
 *
 * Porte de `leitor_pedido_jbs.py` do Emissor Local. O PDF do sistema JBS usa fontes CID
 * (Type0/Identity-H) com mapa ToUnicode; o texto é lido com a posição (x, y) de cada
 * trecho e cada pedido é montado a partir das colunas do relatório.
 *
 * O PDF é tratado como texto latin1 (um caractere por byte), como os `bytes` do Python.
 */
import zlib from 'node:zlib';

// `\s` do Python em bytes: só o espaço ASCII (o do JS também casaria o 0xA0 do latin1).
const S = '[ \\t\\n\\r\\f\\v]';
const reObj = () => new RegExp(`(\\d+)${S}+0${S}+obj${S}*([\\s\\S]*?)endobj`, 'g');
const RE_STREAM = /stream\r?\n([\s\S]*?)\r?\nendstream/;
const reRef = () => new RegExp(`(\\d+)${S}+0${S}+R`, 'g');
const reTokens = () =>
  new RegExp(
    `<[0-9A-Fa-f \\t\\n\\r\\f\\v]*>` +
      `|\\((?:\\\\[\\s\\S]|[^()\\\\])*\\)` +
      `|[-+]?\\d*\\.?\\d+` +
      `|/[^ \\t\\n\\r\\f\\v/\\[\\]<>(){}]+` +
      `|[\\[\\]]` +
      `|[A-Za-z'"*]+`,
    'g',
  );
const NUMERO = /^[-+]?\d*\.?\d+$/;

// --------------------------------------------------------------------------
// Leitura de baixo nível
// --------------------------------------------------------------------------

function objetos(dados) {
  const mapa = new Map();
  for (const m of dados.matchAll(reObj())) mapa.set(Number(m[1]), m[2]);
  return mapa;
}

function inflar(bruto) {
  const buffer = Buffer.from(bruto, 'latin1');
  try {
    return zlib.inflateSync(buffer).toString('latin1');
  } catch {
    try {
      // Como o decompressobj() do Python: aproveita o que der de um fluxo truncado.
      return zlib.inflateSync(buffer, { finishFlush: zlib.constants.Z_SYNC_FLUSH }).toString('latin1');
    } catch {
      return '';
    }
  }
}

function stream(corpo) {
  const achado = RE_STREAM.exec(corpo);
  if (!achado) return '';
  const bruto = achado[1];
  if (corpo.split('stream', 1)[0].includes('/FlateDecode')) return inflar(bruto);
  return bruto;
}

function textoHex(valor) {
  let texto = '';
  for (let i = 0; i < valor.length; i += 4) texto += String.fromCharCode(parseInt(valor.slice(i, i + 4), 16));
  return texto;
}

function mapaUnicode(cmap) {
  const mapa = new Map();
  for (const bloco of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of bloco[1].matchAll(new RegExp(`<([0-9A-Fa-f]+)>${S}*<([0-9A-Fa-f]+)>`, 'g'))) {
      mapa.set(parseInt(m[1], 16), textoHex(m[2]));
    }
  }
  for (const bloco of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    const re = new RegExp(
      `<([0-9A-Fa-f]+)>${S}*<([0-9A-Fa-f]+)>${S}*(<[0-9A-Fa-f]+>|\\[[^\\]]*\\])`,
      'g',
    );
    for (const m of bloco[1].matchAll(re)) {
      const ini = parseInt(m[1], 16);
      const fim = parseInt(m[2], 16);
      const destino = m[3];
      if (destino.startsWith('[')) {
        let deslocamento = 0;
        for (const item of destino.matchAll(/<([0-9A-Fa-f]+)>/g)) {
          mapa.set(ini + deslocamento, textoHex(item[1]));
          deslocamento += 1;
        }
      } else {
        const base = parseInt(destino.slice(1, -1), 16);
        for (let codigo = ini; codigo <= fim; codigo += 1) {
          mapa.set(codigo, String.fromCharCode(base + codigo - ini));
        }
      }
    }
  }
  return mapa;
}

/** Lê o array /W da fonte CID: {código: largura em milésimos de em}. */
function larguras(objs, corpoFonte) {
  const achado = new RegExp(`/W${S}*(\\d+${S}+0${S}+R|\\[)`).exec(corpoFonte);
  if (!achado) return { larguras: new Map(), padrao: 1000 };
  let bruto;
  if (achado[1].startsWith('[')) {
    const inicio = achado.index + achado[0].length - 1;
    let nivel = 0;
    let fim = inicio;
    for (fim = inicio; fim < corpoFonte.length; fim += 1) {
      const c = corpoFonte[fim];
      if (c === '[') nivel += 1;
      else if (c === ']') nivel -= 1;
      if (nivel === 0) break;
    }
    bruto = corpoFonte.slice(inicio, fim + 1);
  } else {
    bruto = objs.get(Number(achado[1].split(new RegExp(`${S}+`))[0])) ?? '';
  }
  const dw = new RegExp(`/DW${S}+(\\d+)`).exec(corpoFonte);
  const padrao = dw ? Number(dw[1]) : 1000;
  const mapa = new Map();
  const limpo = bruto.replace(/^[ \t\n\r\f\v]+|[ \t\n\r\f\v]+$/g, '').slice(1, -1);
  const tokens = limpo.match(/\[|\]|[-+]?\d*\.?\d+/g) ?? [];
  let i = 0;
  while (i < tokens.length) {
    if (i + 1 < tokens.length && tokens[i + 1] === '[') {
      let codigo = Math.trunc(Number(tokens[i]));
      i += 2;
      while (i < tokens.length && tokens[i] !== ']') {
        mapa.set(codigo, Number(tokens[i]));
        codigo += 1;
        i += 1;
      }
      i += 1;
    } else if (i + 2 < tokens.length) {
      const ate = Math.trunc(Number(tokens[i + 1]));
      for (let codigo = Math.trunc(Number(tokens[i])); codigo <= ate; codigo += 1) {
        mapa.set(codigo, Number(tokens[i + 2]));
      }
      i += 3;
    } else {
      break;
    }
  }
  return { larguras: mapa, padrao };
}

function fontes(objs, recursos) {
  const resultado = new Map();
  const achado = new RegExp(`/Font${S}*<<([\\s\\S]*?)>>`).exec(recursos);
  if (!achado) return resultado;
  for (const m of achado[1].matchAll(new RegExp(`/([^ \\t\\n\\r\\f\\v/<>]+)${S}+(\\d+)${S}+0${S}+R`, 'g'))) {
    const corpo = objs.get(Number(m[2])) ?? '';
    const ref = new RegExp(`/ToUnicode${S}+(\\d+)${S}+0${S}+R`).exec(corpo);
    const doisBytes = corpo.includes('/Type0') || corpo.includes('Identity');
    const mapa = ref ? mapaUnicode(stream(objs.get(Number(ref[1])) ?? '')) : new Map();
    const { larguras: mapaLarguras, padrao } = larguras(objs, corpo);
    resultado.set(m[1], { mapa, doisBytes, larguras: mapaLarguras, padrao });
  }
  return resultado;
}

const FONTE_VAZIA = { mapa: new Map(), doisBytes: false, larguras: new Map(), padrao: 500 };
// Um recuo maior que este (em milésimos de em) num TJ separa duas células.
const RECUO_CELULA = 250;

function glifos(token, fonte) {
  const { mapa, doisBytes, larguras: mapaLarguras, padrao } = fonte;
  let bytes;
  if (token.startsWith('<')) {
    bytes = Buffer.from(token.slice(1, -1).replace(/[ \t\n\r\f\v]/g, ''), 'hex');
  } else {
    bytes = Buffer.from(token.slice(1, -1), 'latin1');
  }
  const passo = doisBytes ? 2 : 1;
  const saida = [];
  for (let i = 0; i + passo <= bytes.length; i += passo) {
    const codigo = passo === 2 ? bytes.readUInt16BE(i) : bytes[i];
    const texto = mapa.has(codigo)
      ? mapa.get(codigo)
      : codigo < 256 && mapa.size === 0
        ? String.fromCharCode(codigo)
        : '';
    saida.push([texto, mapaLarguras.has(codigo) ? mapaLarguras.get(codigo) : padrao]);
  }
  return saida;
}

/** round(x, 1) do Python para as coordenadas. */
const arredondar = (valor) => Math.round(valor * 10) / 10;

/**
 * Devolve [[x, y, texto]] com y crescendo para baixo (coordenadas do Tm).
 * Cada TJ pode juntar várias células do relatório separadas por recuos grandes; elas
 * viram trechos separados, cada um com o seu x.
 */
function trechosPagina(conteudo, fontesPagina) {
  const trechos = [];
  let pilha = [];
  let fonte = FONTE_VAZIA;
  let tamanho = 1;
  let x = 0;
  let y = 0;
  let itens = [];
  let dentroArray = false;

  const emitir = (itensOp) => {
    let cursor = x;
    let atual = [];
    let inicio = cursor;
    for (const item of itensOp) {
      if (typeof item === 'number') {
        if (-item >= RECUO_CELULA && atual.length) {
          const texto = atual.join('');
          if (texto.trim()) trechos.push([arredondar(inicio), arredondar(y), texto.trim()]);
          atual = [];
          cursor -= (item / 1000) * tamanho;
          inicio = cursor;
        } else {
          cursor -= (item / 1000) * tamanho;
        }
        continue;
      }
      for (const [texto, largura] of item) {
        if (!atual.length) inicio = cursor;
        atual.push(texto);
        cursor += (largura / 1000) * tamanho;
      }
    }
    const texto = atual.join('');
    if (texto.trim()) trechos.push([arredondar(inicio), arredondar(y), texto.trim()]);
    return cursor;
  };

  for (const [token] of conteudo.matchAll(reTokens())) {
    if (token === '[') {
      dentroArray = true;
      itens = [];
      continue;
    }
    if (token === ']') {
      dentroArray = false;
      continue;
    }
    if (token[0] === '<' || token[0] === '(') {
      const g = glifos(token, fonte);
      if (dentroArray) itens.push(g);
      else itens = [g];
      continue;
    }
    if (NUMERO.test(token)) {
      if (dentroArray) itens.push(Number(token));
      else pilha.push(Number(token));
      continue;
    }
    if (token[0] === '/') {
      pilha.push(token.slice(1));
      continue;
    }
    if (token === 'Tf' && pilha.length >= 2) {
      fonte = fontesPagina.get(String(pilha[pilha.length - 2])) ?? fonte;
      const ultimo = pilha[pilha.length - 1];
      tamanho = typeof ultimo === 'number' ? ultimo : tamanho;
    } else if (token === 'Tm' && pilha.length >= 6) {
      x = Number(pilha[pilha.length - 2]);
      y = Number(pilha[pilha.length - 1]);
    } else if ((token === 'Td' || token === 'TD') && pilha.length >= 2) {
      x += Number(pilha[pilha.length - 2]);
      y += Number(pilha[pilha.length - 1]);
    } else if (token === 'Tj' || token === 'TJ' || token === "'" || token === '"') {
      x = emitir(itens);
      itens = [];
    }
    pilha = [];
  }
  return trechos;
}

/** Lê o PDF (Buffer) e devolve uma lista de páginas; cada página é [[x, y, texto]]. */
export function lerPaginas(buffer) {
  const dados = Buffer.isBuffer(buffer) ? buffer.toString('latin1') : String(buffer);
  const objs = objetos(dados);
  const raiz = new RegExp(`/Root${S}+(\\d+)${S}+0${S}+R`).exec(dados);
  const paginas = [];
  const visitados = new Set();

  const percorrer = (numero, recursosHerdados = '') => {
    // Proteção contra PDF com árvore circular (o Python estouraria a pilha).
    if (visitados.has(numero)) return;
    visitados.add(numero);
    const corpo = objs.get(numero) ?? '';
    let recursos = recursosHerdados;
    const achadoRec = new RegExp(`/Resources${S}+(\\d+)${S}+0${S}+R`).exec(corpo);
    if (achadoRec) recursos = objs.get(Number(achadoRec[1])) ?? '';
    else if (corpo.includes('/Resources')) recursos = corpo;
    if (new RegExp(`/Type${S}*/Pages\\b`).test(corpo)) {
      const kids = new RegExp(`/Kids${S}*\\[([\\s\\S]*?)\\]`).exec(corpo);
      for (const ref of (kids ? kids[1] : '').matchAll(reRef())) percorrer(Number(ref[1]), recursos);
    } else if (new RegExp(`/Type${S}*/Page\\b`).test(corpo)) {
      const fontesPagina = fontes(objs, recursos);
      const conteudos = new RegExp(`/Contents${S}*(\\[[\\s\\S]*?\\]|\\d+${S}+0${S}+R)`).exec(corpo);
      let conteudo = '';
      for (const ref of (conteudos ? conteudos[1] : '').matchAll(reRef())) {
        conteudo += `${stream(objs.get(Number(ref[1])) ?? '')}\n`;
      }
      paginas.push(trechosPagina(conteudo, fontesPagina));
    }
  };

  if (raiz) {
    const catalogo = objs.get(Number(raiz[1])) ?? '';
    const achado = new RegExp(`/Pages${S}+(\\d+)${S}+0${S}+R`).exec(catalogo);
    if (achado) percorrer(Number(achado[1]));
  }
  return paginas;
}

const compararTexto = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Agrupa os trechos em linhas: [[y, [[x, texto], ...]]], de cima para baixo. */
export function linhasPagina(trechos, tolerancia = 3.0) {
  const ordenados = [...trechos].sort((a, b) => a[1] - b[1] || a[0] - b[0] || compararTexto(a[2], b[2]));
  const linhas = [];
  for (const [x, y, texto] of ordenados) {
    const ultima = linhas[linhas.length - 1];
    if (ultima && Math.abs(y - ultima[0]) <= tolerancia) ultima[1].push([x, texto]);
    else linhas.push([y, [[x, texto]]]);
  }
  return linhas.map(([y, itens]) => [y, itens.sort((a, b) => a[0] - b[0] || compararTexto(a[1], b[1]))]);
}

// --------------------------------------------------------------------------
// Pedido Comercial: montagem dos pedidos a partir das linhas
// --------------------------------------------------------------------------

const RE_TITULO = /Pedido Comercial\s*-\s*N\S*\s*(\d+)/i;
const RE_OPERACAO = /Opera\S*o Comercial:\s*(\d+)\s*-\s*(.*)/i;
const RE_CODIGO_NOME = /^\s*(\d+)\s*-?\s*([\s\S]*)$/;

// Colunas da tabela de itens (x inicial do trecho), fixas no formulário JBS.
const COLUNAS_ITEM = [
  ['item', 0, 50],
  ['codigo', 50, 89],
  ['descricao', 89, 380],
  ['qtde', 380, 430],
  ['un', 430, 460],
  ['preco', 460, 520],
  ['valor', 580, 640],
];

/** "1.234,56" → 1234.56; vazio ou inválido → null. */
export function numeroBr(texto) {
  const limpo = String(texto ?? '').trim();
  if (!limpo) return null;
  const normal = limpo.replaceAll('.', '').replace(',', '.');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(normal)) return null;
  return Number(normal);
}

const textoLinha = (itens) => itens.map(([, texto]) => texto).join(' ');
const minusculo = (texto) => texto.toLowerCase();

/** Junta os trechos à direita de um rótulo (até a coluna `ateX`). */
function depoisDe(itens, rotulo, ateX = null) {
  for (let indice = 0; indice < itens.length; indice += 1) {
    const texto = itens[indice][1].trim();
    if (minusculo(texto).startsWith(minusculo(rotulo))) {
      const resto = texto.slice(rotulo.length).trim();
      const partes = resto ? [resto] : [];
      for (const [x2, texto2] of itens.slice(indice + 1)) {
        if (ateX !== null && x2 >= ateX) break;
        partes.push(texto2);
      }
      return partes.join(' ').trim();
    }
  }
  return '';
}

/** Encaixa cada valor na última coluna cujo título começa antes dele. */
function valoresPorColuna(cabecalho, itens) {
  const valores = {};
  for (const [x, texto] of itens) {
    let coluna = null;
    for (const [xCab, nome] of cabecalho) {
      if (xCab <= x + 3) coluna = nome;
      else break;
    }
    if (coluna) valores[coluna] = `${valores[coluna] ?? ''} ${texto}`.trim();
  }
  return valores;
}

// casefold + encode('ascii', 'ignore'): letras acentuadas somem ("Instrução" → "instruo").
const chaveColuna = (nome) => minusculo(nome).replace(/[^\x00-\x7f]/g, '').replace(/[^a-z.]/g, '');

function siglaFilial(texto) {
  const limpo = String(texto ?? '').replace(/\s+/g, ' ').trim();
  const achado = /^(\d+)\s*-\s*(\S+)/.exec(limpo);
  if (achado) return [achado[1], achado[2].toUpperCase()];
  return ['', limpo.toUpperCase()];
}

function pedidoVazio() {
  return {
    numero: '',
    operacao: null,
    operacao_texto: '',
    terceiro_codigo: '',
    terceiro_nome: '',
    logistica_codigo: '',
    logistica_nome: '',
    razao_social: '',
    cidade: '',
    uf: '',
    situacao: '',
    cargas: [],
    itens: [],
    prazo_dias: [],
    observacoes: [],
    peso_liquido: null,
    peso_bruto: null,
    representante_codigo: '',
    representante_nome: '',
    transportadora: '',
    motorista: '',
    placa: '',
  };
}

const arredondar3 = (valor) => Math.round(valor * 1000) / 1000;
const tiraCodigo = (texto) => texto.replace(/^\d+\s+/, '');
const tiraHifens = (texto) => texto.trim().replace(/^[ -]+|[ -]+$/g, '');

function pedidoDaPagina(linhas) {
  const pedido = pedidoVazio();
  let cabecalhoCarga = null;
  let cabecalhoTransporte = null;
  let naTabelaItens = false;
  let naVencimento = false;

  for (const [, itens] of linhas) {
    const texto = textoLinha(itens);
    const primeiro = itens.length ? itens[0][1].trim() : '';

    if (cabecalhoTransporte !== null) {
      // Linha logo abaixo de "Transportadora | Motorista | Placa".
      const valores = {};
      for (const [x, valor] of itens) {
        let coluna = null;
        for (const [xCab, nome] of cabecalhoTransporte) if (xCab <= x + 3) coluna = nome;
        if (coluna) valores[coluna] = `${valores[coluna] ?? ''} ${valor}`.trim();
      }
      // Os nomes vêm com o código na frente ("12345 TRANSPORTADORA ...").
      pedido.transportadora = tiraCodigo(valores.transportadora ?? '');
      const motorista = tiraCodigo(valores.motorista ?? '');
      // "MOTORISTA / RG" é só o marcador da JBS quando ainda não há nome.
      pedido.motorista = motorista.toUpperCase().startsWith('MOTORISTA') ? '' : motorista;
      pedido.placa = (valores.placa ?? '').replaceAll(' ', '').toUpperCase();
      cabecalhoTransporte = null;
      continue;
    }
    if (itens.some(([, t]) => t.trim() === 'Transportadora') && itens.some(([, t]) => t.trim() === 'Placa')) {
      cabecalhoTransporte = itens
        .filter(([, t]) => ['Transportadora', 'Motorista', 'Placa'].includes(t.trim()))
        .map(([x, t]) => [x, minusculo(t.trim())]);
      continue;
    }

    let achado = RE_TITULO.exec(texto);
    if (achado && !pedido.numero) {
      pedido.numero = achado[1];
      continue;
    }
    achado = RE_OPERACAO.exec(texto);
    if (achado && pedido.operacao === null) {
      pedido.operacao = Number(achado[1]);
      pedido.operacao_texto = achado[2].trim();
      continue;
    }
    if (primeiro === 'Terceiro') {
      const esquerda = depoisDe(itens, 'Terceiro', 540);
      achado = RE_CODIGO_NOME.exec(esquerda);
      if (achado) {
        pedido.terceiro_codigo = achado[1];
        pedido.terceiro_nome = tiraHifens(achado[2]);
      }
      let direita = '';
      for (let indice = 0; indice < itens.length; indice += 1) {
        const [x, valor] = itens[indice];
        if (x >= 540 && valor.trim().startsWith('Terceiro Log')) {
          direita = itens
            .slice(indice + 1)
            .map(([, v]) => v)
            .join(' ');
          break;
        }
      }
      achado = RE_CODIGO_NOME.exec(direita);
      if (achado) {
        pedido.logistica_codigo = achado[1];
        pedido.logistica_nome = tiraHifens(achado[2]);
      }
      continue;
    }
    if (primeiro.startsWith('Cliente (Raz')) {
      pedido.razao_social = itens
        .slice(1)
        .map(([, t]) => t)
        .join(' ')
        .trim();
      continue;
    }
    if (itens.some(([, t]) => t.trim() === 'Cidade:')) {
      pedido.cidade = depoisDe(itens, 'Cidade:', 850);
      pedido.uf = depoisDe(itens, 'UF:', 960);
      continue;
    }
    if (primeiro.startsWith('Situa') && primeiro.includes(':')) {
      const rotulo = `${primeiro.split(':', 1)[0]}:`;
      pedido.situacao = depoisDe(itens, rotulo, 240);
      continue;
    }
    if (primeiro === 'Carga') {
      cabecalhoCarga = itens.map(([x, t]) => [x, chaveColuna(t)]);
      continue;
    }
    if (cabecalhoCarga !== null && /^\d{2}$/.test(primeiro) && itens[0][0] > 55) {
      const valores = valoresPorColuna(cabecalhoCarga, itens);
      const [codigoFilial, sigla] = siglaFilial(valores['emp.filial'] ?? '');
      pedido.cargas.push({
        carga: valores.carga ?? primeiro,
        dt_entrega: valores.dtentrega ?? '',
        dt_embarque: valores.dtembarque ?? '',
        instrucao: valores.instruo ?? '',
        dt_instrucao: valores.dtinstruo ?? '',
        inst_filial: valores['inst.filial'] ?? '',
        ped_filial: valores['ped.filial'] ?? '',
        emp_filial: codigoFilial,
        unidade: sigla,
        escala: valores.escala ?? '',
        // Um pedido pode ter várias cargas; cada uma tem itens e pesos.
        itens: [],
        peso_liquido: null,
        peso_bruto: null,
      });
      cabecalhoCarga = null;
      continue;
    }
    if (primeiro === 'Item' && itens.some(([, t]) => t.trim() === 'Produto')) {
      naTabelaItens = true;
      continue;
    }
    if (primeiro.startsWith('PESOS ESTIMADOS')) {
      naTabelaItens = false;
      const liquido = numeroBr(itens.find(([x]) => x >= 150 && x < 255)?.[1] ?? '');
      let bruto = null;
      // O bruto vem logo depois do rótulo "- Bruto:" (às vezes no mesmo trecho).
      for (let indice = 0; indice < itens.length; indice += 1) {
        const valor = itens[indice][1];
        if (valor.includes('Bruto:')) {
          let resto = valor.split('Bruto:').slice(1).join('Bruto:').trim();
          if (!resto && indice + 1 < itens.length) resto = itens[indice + 1][1].trim();
          bruto = numeroBr(resto ? resto.split(/\s+/)[0] : '');
          break;
        }
      }
      if (pedido.cargas.length) {
        const ultima = pedido.cargas[pedido.cargas.length - 1];
        ultima.peso_liquido = liquido;
        ultima.peso_bruto = bruto;
      }
      // No pedido fica a soma das cargas.
      for (const [campo, valor] of [['peso_liquido', liquido], ['peso_bruto', bruto]]) {
        if (valor !== null) pedido[campo] = arredondar3((pedido[campo] ?? 0) + valor);
      }
      continue;
    }
    if (primeiro.startsWith('Representante')) {
      const textoRep = depoisDe(itens, 'Representante:', 540);
      achado = RE_CODIGO_NOME.exec(textoRep);
      if (achado) {
        pedido.representante_codigo = achado[1];
        pedido.representante_nome = tiraHifens(achado[2]);
      }
      continue;
    }
    if (naTabelaItens) {
      const colunas = {};
      for (const [x, valor] of itens) {
        for (const [nome, ini, fim] of COLUNAS_ITEM) {
          if (ini <= x && x < fim) {
            colunas[nome] = `${colunas[nome] ?? ''} ${valor}`.trim();
            break;
          }
        }
      }
      const chaves = Object.keys(colunas);
      if (/^\d{1,3}$/.test(colunas.item ?? '') && colunas.codigo) {
        const ultimaCarga = pedido.cargas[pedido.cargas.length - 1];
        const item = {
          item: colunas.item,
          codigo: colunas.codigo.trim(),
          descricao: colunas.descricao ?? '',
          qtde: numeroBr(colunas.qtde),
          un: (colunas.un ?? '').toUpperCase(),
          preco: numeroBr(colunas.preco),
          valor: numeroBr(colunas.valor),
          carga: ultimaCarga ? ultimaCarga.carga : '',
        };
        pedido.itens.push(item);
        if (ultimaCarga) ultimaCarga.itens.push(item);
      } else if (pedido.itens.length && chaves.length === 1 && chaves[0] === 'descricao') {
        // Descrição longa quebrada na linha seguinte.
        pedido.itens[pedido.itens.length - 1].descricao += ` ${colunas.descricao}`;
      }
      continue;
    }
    if (primeiro === 'Vencimento') {
      naVencimento = true;
      continue;
    }
    if (primeiro.startsWith('Digitador') || primeiro === 'Evento' || primeiro.startsWith('Informa')) {
      naVencimento = false;
      continue;
    }
    if (naVencimento) {
      for (const [x, bruto] of itens) {
        const valor = bruto.trim();
        if (x >= 60 && x < 95 && /^\d{1,3}$/.test(valor)) {
          pedido.prazo_dias.push(Number(valor));
        } else if (x >= 670 && !/^\d{1,2}$/.test(valor) && !valor.startsWith('Observa')) {
          pedido.observacoes.push(valor);
        }
      }
    }
  }
  return pedido;
}

/** Lê o PDF "Pedido Comercial" e devolve a lista de pedidos JBS. */
export function extrairPedidos(buffer) {
  const pedidos = [];
  for (const trechos of lerPaginas(buffer)) {
    const linhas = linhasPagina(trechos);
    const titulo = linhas.slice(0, 3).some(([, itens]) => RE_TITULO.test(textoLinha(itens)));
    const pedido = pedidoDaPagina(linhas);
    if (titulo || !pedidos.length) {
      pedidos.push(pedido);
    } else {
      // Página de continuação do mesmo pedido.
      const anterior = pedidos[pedidos.length - 1];
      // Itens sem cabeçalho de carga nesta página continuam a última carga.
      if (anterior.cargas.length) {
        const ultima = anterior.cargas[anterior.cargas.length - 1];
        for (const item of pedido.itens) {
          if (!item.carga) {
            item.carga = ultima.carga;
            ultima.itens.push(item);
          }
        }
      }
      for (const campo of ['itens', 'prazo_dias', 'observacoes', 'cargas']) anterior[campo].push(...pedido[campo]);
      for (const campo of ['peso_liquido', 'peso_bruto']) {
        if (pedido[campo] !== null) anterior[campo] = arredondar3((anterior[campo] ?? 0) + pedido[campo]);
      }
    }
  }
  return pedidos;
}

/** [30, 30, 45] → "30/45 dias". */
export function prazoTexto(dias) {
  const unicos = [...new Set(dias ?? [])].filter(Boolean);
  return unicos.length ? `${unicos.join('/')} dias` : '';
}

/** dd/mm/aaaa → número para ordenar; data inválida vai para o fim. */
export function dataOrdem(texto) {
  const achado = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(texto ?? '').trim());
  if (!achado) return Number.MAX_SAFE_INTEGER;
  return Number(achado[3]) * 10000 + Number(achado[2]) * 100 + Number(achado[1]);
}

/** Ordem da Escala: com escala primeiro (numérica); sem escala no fim, pelo nº do pedido. */
export function ordemEscala(a, b) {
  const chave = ([pedido, carga]) => {
    const escala = String(carga.escala ?? '').trim();
    const numerica = /^\d+$/.test(escala);
    return [numerica ? 0 : 1, numerica ? Number(escala) : 0, pedido.numero];
  };
  const [x, y] = [chave(a), chave(b)];
  return x[0] - y[0] || x[1] - y[1] || compararTexto(x[2], y[2]);
}

/**
 * Agrupa as cargas dos pedidos por embarque, entrega, unidade e Inst. Filial.
 * Devolve { grupos, ignorados }. Cada grupo tem `pedidos` e, na mesma ordem, `cargas`
 * (a carga do pedido que pertence ao grupo), na ordem da Escala.
 */
export function agruparPedidos(pedidos, { operacoes = [3, 9], ignorarUnidades = ['MTZ'] } = {}) {
  const grupos = new Map();
  const ignorados = [];
  for (const pedido of pedidos) {
    if (!operacoes.includes(pedido.operacao)) {
      ignorados.push([pedido, `Operação ${pedido.operacao} não é emitida pelo app`]);
      continue;
    }
    if (!pedido.cargas.length) {
      ignorados.push([pedido, 'sem dados de carga (datas/unidade)']);
      continue;
    }
    const varias = pedido.cargas.length > 1;
    for (const carga of pedido.cargas) {
      if (ignorarUnidades.includes(carga.unidade)) {
        let motivo = `unidade ${carga.unidade} ignorada`;
        if (varias) motivo = `carga ${carga.carga}: ${motivo}`;
        ignorados.push([pedido, motivo]);
        continue;
      }
      const chave = JSON.stringify([carga.dt_embarque, carga.dt_entrega, carga.unidade, carga.inst_filial]);
      if (!grupos.has(chave)) grupos.set(chave, []);
      grupos.get(chave).push([pedido, carga]);
    }
  }

  const resultado = [];
  for (const [chave, paresBrutos] of grupos) {
    const [embarque, entrega, unidade, instFilial] = JSON.parse(chave);
    const pares = [...paresBrutos].sort(ordemEscala);
    resultado.push({
      data_embarque: embarque,
      data_entrega: entrega,
      unidade,
      inst_filial: instFilial,
      pedidos: pares.map(([pedido]) => pedido),
      cargas: pares.map(([, carga]) => carga),
    });
  }
  resultado.sort(
    (a, b) =>
      dataOrdem(a.data_embarque) - dataOrdem(b.data_embarque) ||
      compararTexto(a.unidade, b.unidade) ||
      compararTexto(a.inst_filial, b.inst_filial),
  );
  return { grupos: resultado, ignorados };
}
