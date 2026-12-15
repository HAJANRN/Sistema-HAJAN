import fs from 'node:fs';
import path from 'node:path';
import { PDFParse } from 'pdf-parse';

/**
 * Leitura das notas fiscais (NF-e) que ficam na pasta do Drive: o XML traz os dados da nota e o
 * PDF (DANFE) é o que o escritório abre na tela. Os dois se ligam pela chave de acesso de 44
 * dígitos, e a chave se liga ao faturamento do ERP pelo número e série que ela carrega.
 *
 * Tudo aqui é puro (texto/bytes entram, objeto sai): serve tanto para o servidor local quanto
 * para uma função na nuvem que leia a pasta pela API do Drive.
 */

/** Códigos IBGE das UFs que podem aparecer no começo da chave. */
const UFS = new Set([
  11, 12, 13, 14, 15, 16, 17, 21, 22, 23, 24, 25, 26, 27, 28, 29, 31, 32, 33, 35, 41, 42, 43, 50,
  51, 52, 53,
]);

/** Dígito verificador da chave: módulo 11 com pesos 2..9 da direita para a esquerda. */
function digitoChave(base43) {
  let soma = 0;
  let peso = 2;
  for (let i = base43.length - 1; i >= 0; i -= 1) {
    soma += Number(base43[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

/** Chave de NF-e (modelo 55) ou NFC-e (65) com UF e dígito verificador corretos. */
export function chaveValida(chave) {
  const digitos = String(chave ?? '');
  if (!/^\d{44}$/.test(digitos)) return false;
  if (!UFS.has(Number(digitos.slice(0, 2)))) return false;
  const modelo = digitos.slice(20, 22);
  if (modelo !== '55' && modelo !== '65') return false;
  return digitoChave(digitos.slice(0, 43)) === Number(digitos[43]);
}

/** O que a própria chave diz da nota, sem precisar do XML. */
export function decodificarChave(chave) {
  if (!chaveValida(chave)) return null;
  return {
    chave,
    uf: Number(chave.slice(0, 2)),
    anoMes: `20${chave.slice(2, 4)}-${chave.slice(4, 6)}`,
    cnpjEmitente: chave.slice(6, 20),
    modelo: chave.slice(20, 22),
    serie: String(Number(chave.slice(22, 25))),
    numero: String(Number(chave.slice(25, 34))),
  };
}

/**
 * Procura a chave de acesso num texto livre (texto do DANFE, nome do arquivo). No DANFE ela vem
 * em grupos de 4 dígitos separados por espaço ou ponto; quando há várias candidatas, fica a que
 * aparece mais vezes (o DANFE repete a chave no canhoto e no quadro principal).
 */
export function encontrarChave(texto) {
  const contagem = new Map();
  for (const trecho of String(texto ?? '').match(/\d[\d .]*\d/g) ?? []) {
    const digitos = trecho.replace(/\D/g, '');
    if (digitos.length < 44) continue;
    for (let inicio = 0; inicio + 44 <= digitos.length; inicio += 1) {
      const candidata = digitos.slice(inicio, inicio + 44);
      if (chaveValida(candidata)) contagem.set(candidata, (contagem.get(candidata) ?? 0) + 1);
    }
  }
  let melhor = null;
  for (const [chave, vezes] of contagem) {
    if (!melhor || vezes > melhor.vezes) melhor = { chave, vezes };
  }
  return melhor?.chave ?? null;
}

/**
 * Chave para casar a nota do arquivo com a do faturamento do ERP: o ERP às vezes manda o número
 * com zeros à esquerda e a série vazia, então os dois lados passam por aqui.
 */
export function chaveDeCasamento(numero, serie) {
  const n = Number(String(numero ?? '').replace(/\D/g, ''));
  if (!n) return null;
  const s = serie == null || String(serie).trim() === '' ? null : Number(String(serie).replace(/\D/g, ''));
  return s == null || Number.isNaN(s) ? `${n}` : `${n}-${s}`;
}

// ---------------------------------------------------------------- XML

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function textoXml(bruto) {
  return bruto
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (inteiro, nome) => {
      if (nome[0] === '#') {
        const codigo = nome[1].toLowerCase() === 'x' ? parseInt(nome.slice(2), 16) : Number(nome.slice(1));
        return Number.isFinite(codigo) ? String.fromCodePoint(codigo) : inteiro;
      }
      return ENTIDADES[nome.toLowerCase()] ?? inteiro;
    })
    .trim();
}

/** Primeiro <tag>…</tag> do trecho, com ou sem prefixo de namespace (nfe:tag). */
function bloco(xml, tag) {
  if (!xml) return null;
  const re = new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, 'i');
  return re.exec(xml)?.[1] ?? null;
}

/** <obsCont xCampo="PLACA"><xTexto>…</xTexto></obsCont> → { PLACA: '…' } (nome do campo em maiúsculas). */
function camposObservacao(infAdic) {
  const campos = {};
  const padrao = /<(?:\w+:)?obsCont\b[^>]*\bxCampo\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/(?:\w+:)?obsCont>/gi;
  for (const [, nome, conteudo] of String(infAdic ?? '').matchAll(padrao)) {
    const texto = /<(?:\w+:)?xTexto>([\s\S]*?)<\/(?:\w+:)?xTexto>/i.exec(conteudo)?.[1]?.trim();
    if (texto) campos[nome.trim().toUpperCase()] = texto;
  }
  return campos;
}

function blocos(xml, tag) {
  if (!xml) return [];
  const re = new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, 'gi');
  return [...xml.matchAll(re)].map((m) => m[1]);
}

const valor = (xml, tag) => {
  const bruto = bloco(xml, tag);
  return bruto == null ? null : textoXml(bruto);
};

const numero = (xml, tag) => {
  const bruto = valor(xml, tag);
  if (bruto == null || bruto === '') return null;
  const n = Number(bruto);
  return Number.isFinite(n) ? n : null;
};

/** Bytes do arquivo para texto, respeitando o encoding declarado (há emissor em ISO-8859-1). */
export function textoDoXml(bytes) {
  if (typeof bytes === 'string') return bytes.replace(/^﻿/, '');
  const buffer = Buffer.from(bytes);
  const cabecalho = buffer.subarray(0, 200).toString('latin1');
  const latin = /encoding\s*=\s*["'](iso-8859-1|latin-?1|windows-1252)["']/i.test(cabecalho);
  return buffer.toString(latin ? 'latin1' : 'utf8').replace(/^﻿/, '');
}

const EVENTOS = {
  110111: 'cancelamento',
  110110: 'carta_correcao',
};

/**
 * Lê o XML de uma NF-e (nfeProc ou NFe solta) ou de um evento dela (cancelamento, carta de
 * correção). Devolve { ok: false, reason } para qualquer outro XML da pasta.
 */
export function lerXmlNota(conteudo) {
  const xml = textoDoXml(conteudo);

  const evento = bloco(xml, 'infEvento');
  if (evento && !bloco(xml, 'infNFe')) {
    const chave = valor(evento, 'chNFe');
    if (!chaveValida(chave)) return { ok: false, reason: 'evento sem chave de NF-e válida' };
    const codigo = valor(evento, 'tpEvento');
    return {
      ok: true,
      tipo: EVENTOS[codigo] ?? 'evento',
      codigoEvento: codigo,
      chave,
      data: valor(evento, 'dhEvento'),
      descricao: valor(evento, 'xCorrecao') ?? valor(evento, 'xJust') ?? valor(evento, 'descEvento'),
    };
  }

  const inf = bloco(xml, 'infNFe');
  if (!inf) return { ok: false, reason: 'XML não é de NF-e' };

  const ide = bloco(inf, 'ide');
  const emit = bloco(inf, 'emit');
  const dest = bloco(inf, 'dest');
  const enderDest = bloco(dest, 'enderDest');
  const total = bloco(bloco(inf, 'total'), 'ICMSTot');
  const cobranca = bloco(inf, 'cobr');
  const prot = bloco(xml, 'infProt');

  const idAtributo = /<(?:\w+:)?infNFe[^>]*\bId\s*=\s*["']NFe(\d{44})["']/i.exec(xml)?.[1] ?? null;
  const chave = [valor(prot, 'chNFe'), idAtributo].find(chaveValida) ?? null;
  if (!chave) return { ok: false, reason: 'NF-e sem chave de acesso válida' };

  const volumes = blocos(bloco(inf, 'transp'), 'vol');
  const somaVolumes = (tag) => {
    const valores = volumes.map((vol) => numero(vol, tag)).filter((n) => n != null);
    return valores.length ? Math.round(valores.reduce((a, b) => a + b, 0) * 1000) / 1000 : null;
  };

  const itens = blocos(inf, 'det').map((det) => {
    const prod = bloco(det, 'prod');
    return {
      codigo: valor(prod, 'cProd'),
      descricao: valor(prod, 'xProd'),
      quantidade: numero(prod, 'qCom'),
      unidade: valor(prod, 'uCom'),
      valorUnitario: numero(prod, 'vUnCom'),
      valor: numero(prod, 'vProd'),
    };
  });
  const duplicatas = blocos(cobranca, 'dup').map((dup) => ({
    numero: valor(dup, 'nDup'),
    vencimento: valor(dup, 'dVenc'),
    valor: numero(dup, 'vDup'),
  }));

  const status = valor(prot, 'cStat');
  const tipoOperacao = valor(ide, 'tpNF');

  return {
    ok: true,
    tipo: 'nfe',
    chave,
    numero: String(Number(valor(ide, 'nNF') ?? chave.slice(25, 34))),
    serie: String(Number(valor(ide, 'serie') ?? chave.slice(22, 25))),
    modelo: valor(ide, 'mod') ?? chave.slice(20, 22),
    emissao: valor(ide, 'dhEmi') ?? valor(ide, 'dEmi'),
    naturezaOperacao: valor(ide, 'natOp'),
    entrada: tipoOperacao === '0',
    emitente: {
      cnpj: valor(emit, 'CNPJ') ?? valor(emit, 'CPF'),
      nome: valor(emit, 'xNome'),
    },
    destinatario: {
      documento: valor(dest, 'CNPJ') ?? valor(dest, 'CPF'),
      nome: valor(dest, 'xNome'),
      cidade: valor(enderDest, 'xMun'),
      uf: valor(enderDest, 'UF'),
    },
    valor: numero(total, 'vNF'),
    valorProdutos: numero(total, 'vProd'),
    duplicatas,
    pesoLiquido: somaVolumes('pesoL'),
    pesoBruto: somaVolumes('pesoB'),
    itens,
    // sem protocolo = XML ainda não autorizado (ou exportado só a NFe, sem o nfeProc)
    autorizada: status == null ? null : status === '100' || status === '150',
    protocolo: valor(prot, 'nProt'),
    situacao: status,
    chaveDeCasamento: chaveDeCasamento(valor(ide, 'nNF'), valor(ide, 'serie')),
    transportadora: valor(bloco(bloco(inf, 'transp'), 'transporta'), 'xNome'),
    transportadoraDados: dadosTransportadora(bloco(bloco(inf, 'transp'), 'transporta')),
    camposObservacao: camposObservacao(bloco(inf, 'infAdic')),
  };
}

/** CNPJ, IE, cidade e UF do bloco <transporta>; null sem transportadora. */
function dadosTransportadora(transporta) {
  if (!transporta) return null;
  return {
    cnpj: valor(transporta, 'CNPJ'),
    ie: valor(transporta, 'IE'),
    cidade: valor(transporta, 'xMun'),
    uf: valor(transporta, 'UF'),
  };
}

// ---------------------------------------------------------------- PDF (DANFE)

/**
 * Lê o DANFE só para achar a chave: os dados vêm do XML. Quando o PDF é imagem escaneada (sem
 * texto), ainda tenta a chave pelo nome do arquivo, que muitos emissores usam.
 */
export async function lerDanfe(entrada, { nome } = {}) {
  const nomeArquivo = nome ?? (typeof entrada === 'string' ? path.basename(entrada) : '');
  const bytes = typeof entrada === 'string' ? fs.readFileSync(entrada) : entrada;

  let texto = '';
  let erroLeitura = null;
  const parser = new PDFParse({ data: new Uint8Array(bytes) });
  try {
    texto = String((await parser.getText()).text ?? '');
  } catch (error) {
    erroLeitura = error?.message ?? String(error);
  } finally {
    await parser.destroy();
  }

  const chaveTexto = encontrarChave(texto);
  const chaveNome = encontrarChave(nomeArquivo);
  const chave = chaveTexto ?? chaveNome;
  if (!chave) {
    const semTexto = !texto.replace(/\s/g, '');
    return {
      ok: false,
      reason: erroLeitura
        ? `não consegui ler o PDF (${erroLeitura})`
        : semTexto
          ? 'PDF sem texto (provavelmente escaneado) e sem a chave no nome do arquivo'
          : 'não achei a chave de acesso no PDF',
    };
  }
  const dados = decodificarChave(chave);
  return {
    ok: true,
    tipo: 'danfe',
    ...dados,
    origemChave: chaveTexto ? 'texto' : 'nome',
    chaveDeCasamento: chaveDeCasamento(dados.numero, dados.serie),
  };
}

// ---------------------------------------------------------------- pasta

const EXTENSOES = new Set(['.xml', '.pdf']);

/** Só os arquivos que interessam: XML e PDF, ignorando temporários do Office/Drive. */
export const ehArquivoDeNota = (nome) =>
  EXTENSOES.has(path.extname(String(nome)).toLowerCase()) && !/^(~\$|\.)/.test(path.basename(String(nome)));

/**
 * Junta o que veio de vários arquivos numa nota por chave: o XML dá os dados, o PDF dá o arquivo
 * para abrir, e o evento de cancelamento marca a nota. O que não fecha par vai para `incompletas`.
 *
 * `arquivos` é uma lista de { caminho, resultado } com o resultado de lerXmlNota/lerDanfe.
 */
export function agruparNotas(arquivos) {
  const porChave = new Map();
  const comErro = [];
  const pegar = (chave) => {
    if (!porChave.has(chave)) {
      porChave.set(chave, { chave, dados: null, xml: null, pdf: null, cancelada: false, eventos: [] });
    }
    return porChave.get(chave);
  };

  for (const { caminho, resultado } of arquivos) {
    if (!resultado?.ok) {
      comErro.push({ caminho, motivo: resultado?.reason ?? 'não lido' });
      continue;
    }
    const nota = pegar(resultado.chave);
    if (resultado.tipo === 'nfe') {
      nota.dados = resultado;
      nota.xml = caminho;
      if (resultado.situacao === '101' || resultado.situacao === '135') nota.cancelada = true;
    } else if (resultado.tipo === 'danfe') {
      // PDF repetido (cópia, versão nova): fica o primeiro; o texto da chave vale mais que o nome
      if (!nota.pdf || (resultado.origemChave === 'texto' && nota.origemPdf !== 'texto')) {
        nota.pdf = caminho;
        nota.origemPdf = resultado.origemChave;
      }
    } else {
      nota.eventos.push({ ...resultado, caminho });
      if (resultado.tipo === 'cancelamento') nota.cancelada = true;
    }
  }

  const notas = [];
  const incompletas = [];
  for (const nota of porChave.values()) {
    const { origemPdf, ...limpa } = nota;
    const chaveInfo = decodificarChave(nota.chave);
    const completa = {
      ...limpa,
      numero: nota.dados?.numero ?? chaveInfo.numero,
      serie: nota.dados?.serie ?? chaveInfo.serie,
      chaveDeCasamento: nota.dados?.chaveDeCasamento ?? chaveDeCasamento(chaveInfo.numero, chaveInfo.serie),
    };
    notas.push(completa);
    if (!nota.xml || !nota.pdf) {
      incompletas.push({ chave: nota.chave, numero: completa.numero, falta: !nota.xml ? 'xml' : 'pdf' });
    }
  }
  notas.sort((a, b) => Number(a.numero) - Number(b.numero));
  return { notas, incompletas, comErro };
}

/**
 * Índice para achar o arquivo da nota a partir da nota do faturamento do ERP. Indexa por
 * número+série e também só por número — este último só quando o número não se repete em outra
 * série, para nunca ligar a nota errada.
 */
export function indiceDeNotas(notas) {
  const porCompleta = new Map();
  const porNumero = new Map();
  for (const nota of notas) {
    if (nota.chaveDeCasamento) porCompleta.set(nota.chaveDeCasamento, nota);
    const n = String(Number(nota.numero));
    porNumero.set(n, porNumero.has(n) ? null : nota);
  }
  return (numeroErp, serieErp) => {
    const completa = chaveDeCasamento(numeroErp, serieErp);
    if (!completa) return null;
    if (porCompleta.has(completa)) return porCompleta.get(completa);
    // série vazia no ERP: casa só se o número for único
    if (!completa.includes('-')) return porNumero.get(completa) ?? null;
    return null;
  };
}
