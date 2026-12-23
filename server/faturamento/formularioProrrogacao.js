import fs from 'node:fs';
import path from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { MODELO_PRORROGACAO } from '../config.js';

const PLANILHA = 'xl/worksheets/sheet1.xml';
const TEXTOS_COMPARTILHADOS = 'xl/sharedStrings.xml';
const MAX_BYTES_DESCOMPRIMIDOS = 50 * 1024 * 1024;
const CELULAS_OBRIGATORIAS = ['C6', 'G6', 'C8', 'G8', ...[16, 17, 18].flatMap((l) => ['C', 'D', 'E', 'F', 'G'].map((c) => `${c}${l}`))];
const ROTULOS_OBRIGATORIOS = ['Cliente:', 'NF', 'Valor', 'Data Vencimento'];
const LINHA_DA_PRIMEIRA_PARCELA = 16;
const MAX_PARCELAS = 3;
const COLUNAS_DA_PARCELA = ['C', 'D', 'E', 'F', 'G'];
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

const falhar = (mensagem, status = 400) => Object.assign(new Error(mensagem), { status });

function abrirPacote(bytes, nomes) {
  try {
    return unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        if (originalSize > MAX_BYTES_DESCOMPRIMIDOS) throw new Error('arquivo grande demais');
        return !nomes || nomes.includes(name);
      },
    });
  } catch {
    throw falhar('o arquivo enviado não é uma planilha .xlsx válida');
  }
}

const textosDe = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => m[1].trim());
const regexCelula = (ref) => new RegExp(`<c r="${ref}"(?=[\\s/>])[^>]*?(?:/>|>[\\s\\S]*?</c>)`);

/** Confere que é um .xlsx com o layout do modelo (células e rótulos); senão lança erro 400. */
export function validarModelo(bytes) {
  const arquivos = abrirPacote(bytes, [PLANILHA, TEXTOS_COMPARTILHADOS]);
  const planilha = arquivos[PLANILHA];
  if (!planilha) throw falhar('a planilha 1 não foi encontrada no arquivo enviado');
  const xml = strFromU8(planilha);
  const faltam = CELULAS_OBRIGATORIAS.filter((ref) => !regexCelula(ref).test(xml));
  if (faltam.length) throw falhar(`o modelo não tem o layout esperado (faltam as células ${faltam.join(', ')})`);
  const compartilhados = arquivos[TEXTOS_COMPARTILHADOS] ? strFromU8(arquivos[TEXTOS_COMPARTILHADOS]) : '';
  const rotulos = new Set([...textosDe(compartilhados), ...textosDe(xml)]);
  const semRotulo = ROTULOS_OBRIGATORIOS.filter((rotulo) => !rotulos.has(rotulo));
  if (semRotulo.length) throw falhar(`o modelo não tem o layout esperado (faltam os textos: ${semRotulo.join(', ')})`);
}

export const modeloExiste = (caminho = MODELO_PRORROGACAO) => fs.existsSync(caminho);

export function guardarModelo(bytes, caminho = MODELO_PRORROGACAO) {
  validarModelo(bytes);
  fs.mkdirSync(path.dirname(caminho), { recursive: true });
  const temporario = `${caminho}.${process.pid}.tmp`;
  fs.writeFileSync(temporario, bytes);
  fs.renameSync(temporario, caminho);
}

export function lerModelo(caminho = MODELO_PRORROGACAO) {
  if (!modeloExiste(caminho)) throw falhar('o modelo do formulário ainda não foi enviado', 409);
  return fs.readFileSync(caminho);
}

const escapar = (texto) =>
  texto
    .toWellFormed()
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

function serialDoExcel(iso) {
  const partes = ISO.exec(String(iso));
  if (!partes) throw falhar(`data inválida: ${iso}`);
  const [ano, mes, dia] = partes.slice(1).map(Number);
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  if (data.getUTCFullYear() !== ano || data.getUTCMonth() !== mes - 1 || data.getUTCDate() !== dia) throw falhar(`data inválida: ${iso}`);
  return Math.round((data.getTime() - Date.UTC(1899, 11, 30)) / 86_400_000);
}

function numero(valor, nome, { inteiro = false, minimo = -Infinity } = {}) {
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < minimo || (inteiro && !Number.isInteger(valor))) {
    throw falhar(`${nome} inválido`);
  }
  return String(valor);
}

function texto(valor, nome) {
  if (typeof valor !== 'string' && typeof valor !== 'number') throw falhar(`${nome} inválido`);
  return String(valor);
}

/** Troca o conteúdo da célula `ref` mantendo o estilo (`s=`); `conteudo` null deixa a célula vazia. */
function escreverCelula(xml, ref, conteudo) {
  const padrao = regexCelula(ref);
  const atual = padrao.exec(xml);
  if (!atual) throw falhar(`o modelo não tem a célula ${ref}`);
  const estilo = /\ss="([^"]*)"/.exec(atual[0].slice(0, atual[0].indexOf('>') + 1))?.[1];
  const atributos = estilo === undefined ? '' : ` s="${estilo}"`;
  let nova = `<c r="${ref}"${atributos}/>`;
  if (conteudo?.tipo === 'texto') {
    nova = `<c r="${ref}"${atributos} t="inlineStr"><is><t xml:space="preserve">${escapar(conteudo.valor)}</t></is></c>`;
  } else if (conteudo?.tipo === 'numero') {
    nova = `<c r="${ref}"${atributos}><v>${conteudo.valor}</v></c>`;
  }
  return xml.replace(padrao, () => nova);
}

const comoTexto = (valor, nome) => ({ tipo: 'texto', valor: texto(valor, nome) });
const comoNumero = (valor) => ({ tipo: 'numero', valor });

function celulasDaParcela(parcela) {
  const dias = numero(parcela.dias, 'dias', { inteiro: true, minimo: 1 });
  const vencimento = serialDoExcel(parcela.vencimento);
  const novaData = serialDoExcel(parcela.novaData);
  if (novaData !== vencimento + Number(dias)) throw falhar('nova data não confere com vencimento e dias');
  return [
    comoTexto(parcela.nota, 'nota'),
    comoNumero(numero(parcela.valor, 'valor', { minimo: 0 })),
    comoNumero(vencimento),
    comoNumero(dias),
    comoNumero(novaData),
  ];
}

function celulasDoFormulario(dados) {
  const celulas = [
    ['C6', comoNumero(serialDoExcel(dados.data))],
    ['G6', comoTexto(dados.unidade, 'unidade')],
    ['C8', comoTexto(dados.cliente, 'cliente')],
    ['G8', comoNumero(numero(dados.divisao, 'divisão', { inteiro: true, minimo: 1 }))],
  ];
  for (let indice = 0; indice < MAX_PARCELAS; indice += 1) {
    const linha = LINHA_DA_PRIMEIRA_PARCELA + indice;
    const conteudos = dados.parcelas[indice] ? celulasDaParcela(dados.parcelas[indice]) : COLUNAS_DA_PARCELA.map(() => null);
    COLUNAS_DA_PARCELA.forEach((coluna, i) => celulas.push([`${coluna}${linha}`, conteudos[i]]));
  }
  return celulas;
}

/** Preenche o modelo mexendo só no XML da planilha 1; todo o resto do pacote sai idêntico. */
export function preencherFormulario(modelo, dados) {
  if (!Array.isArray(dados?.parcelas) || dados.parcelas.length < 1 || dados.parcelas.length > MAX_PARCELAS) {
    throw falhar(`informe de 1 a ${MAX_PARCELAS} parcelas`);
  }
  const celulas = celulasDoFormulario(dados);
  validarModelo(modelo);
  const arquivos = abrirPacote(modelo);
  const xml = celulas.reduce((atual, [ref, conteudo]) => escreverCelula(atual, ref, conteudo), strFromU8(arquivos[PLANILHA]));
  return zipSync({ ...arquivos, [PLANILHA]: strToU8(xml) });
}

const PROIBIDOS = /[\\/:*?"<>|\u0000-\u001f]/g;
const MAX_PARTE_DO_NOME = 70;
const limpar = (valor) =>
  String(valor ?? '')
    .toWellFormed()
    .replace(PROIBIDOS, '-')
    .replace(/[\ufffe\uffff\ufffd]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_PARTE_DO_NOME)
    .toWellFormed()
    .trim();

export function nomeDoArquivo({ nota, tipo, numero: numeroDoPedido, unidade, cliente }) {
  const [n, t, p, u, c] = [nota, tipo, numeroDoPedido, unidade, cliente].map(limpar);
  return `FORMULARIO PRORROGACAO NF JBS ${n} Pedido Hajan ${t} ${p} ${u} - ${c}.XLSX`;
}
