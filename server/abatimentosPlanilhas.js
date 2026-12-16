/** Leitura das três planilhas da JBS sobre devoluções. Só as linhas da HAJAN saem daqui. */
import XLSX from 'xlsx';
import { inflateRawSync } from 'node:zlib';

export const REPRESENTANTE = '1677169';

const erro400 = (mensagem) => Object.assign(new Error(mensagem), { status: 400 });
const texto = (valor) => String(valor ?? '').trim();
const centavos = (valor) => Math.round((typeof valor === 'number' ? valor : Number(texto(valor).replace(/,/g, '')) || 0) * 100);
const dia = (serial) =>
  typeof serial === 'number' ? new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000).toISOString().slice(0, 10) : '';

const COMUNS = [
  'Dados Título/Título', 'Dados Título/Data Vencimento', 'Dados Título/Data Lançamento',
  'Terceiro/Código', 'Terceiro/Nome', 'Terceiro Centralizador/Código', 'Terceiro Centralizador/Nome',
  'Tipo Pagamento/Nome', 'Tipo Pagamento/Assinado', 'Representante/Código', 'Valores/Saldo',
];
const DE_CADA = {
  ap: [...COMUNS, 'Ocorrência/Ocorrência (RACC)', 'Dados Título/Documento'],
  titulos: [...COMUNS, 'Dados Título/Documento', 'Valores/Parcela', 'Valores/Quitado'],
  ra: ['Representante', 'Terceiro Nome', 'NFD Numero', 'NF Origem Numero', 'NPrinting2 - Devolucao Valor (R$)', 'Devolução Status', 'Dias em Aberto', 'RA Codigo'],
};
const NOMES = { ap: 'de APs disponíveis', titulos: 'de posição de títulos', ra: 'de RA e XML sem processo' };

/** A maior planilha real abre em ~26 MB; o teto barra o arquivo feito para estourar a memória. */
const MAXIMO_ABERTO = 150 * 1024 * 1024;

const GRANDE_DEMAIS = 'a planilha é grande demais para importar';

/** Descompacta cada parte só para contar o que sai: o tamanho que o arquivo declara pode ser mentira. */
function contarAberto(buffer) {
  const fim = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let posicao = buffer.readUInt32LE(fim + 16);
  let total = 0;
  for (let resta = buffer.readUInt16LE(fim + 10); resta > 0; resta -= 1) {
    if (buffer.readUInt32LE(posicao) !== 0x02014b50) throw new Error('diretório inválido');
    const local = buffer.readUInt32LE(posicao + 42);
    const inicio = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const comprimido = buffer.subarray(inicio, inicio + buffer.readUInt32LE(posicao + 20));
    total +=
      buffer.readUInt16LE(posicao + 10) === 0
        ? comprimido.length
        : inflateRawSync(buffer.subarray(inicio), { maxOutputLength: MAXIMO_ABERTO - total + 1 }).length;
    if (total > MAXIMO_ABERTO) throw erro400(GRANDE_DEMAIS);
    posicao += 46 + buffer.readUInt16LE(posicao + 28) + buffer.readUInt16LE(posicao + 30) + buffer.readUInt16LE(posicao + 32);
  }
}

function conferirTamanho(buffer) {
  if (buffer.subarray(0, 2).toString() !== 'PK') return;
  try {
    contarAberto(buffer);
  } catch (erro) {
    if (erro.status) throw erro;
    if (erro.code === 'ERR_BUFFER_TOO_LARGE') throw erro400(GRANDE_DEMAIS);
    throw erro400('não consegui ler o arquivo: envie a planilha em .xlsx');
  }
}

function abaEmLinhas(buffer, nome) {
  conferirTamanho(buffer);
  let wb;
  try {
    wb = XLSX.read(buffer, { type: 'buffer' });
  } catch {
    throw erro400('não consegui ler o arquivo: envie a planilha em .xlsx');
  }
  const aba = wb.Sheets[nome];
  if (!aba) throw erro400(`não achei a aba "${nome}": esta é a planilha certa?`);
  return XLSX.utils.sheet_to_json(aba, { header: 1, defval: '', raw: true, blankrows: false });
}

/** Posição de cada chave usada; a que faltar é citada no erro. */
function indices(chaves, tipo) {
  return Object.fromEntries(
    DE_CADA[tipo].map((chave) => {
      const i = chaves.indexOf(chave);
      if (i < 0) throw erro400(`a planilha ${NOMES[tipo]} está sem a coluna ${chave}`);
      return [chave, i];
    }),
  );
}

/** AP e posição: a 1ª linha nomeia o grupo (só na primeira coluna dele), a 2ª a coluna. */
function comDoisCabecalhos(buffer) {
  const [grupos = [], nomes = [], ...linhas] = abaEmLinhas(buffer, 'Sheet');
  let grupo = '';
  const chaves = nomes.map((nome, i) => {
    grupo = texto(grupos[i]) || grupo;
    return `${grupo}/${texto(nome)}`;
  });
  return { chaves, linhas };
}

const oQueE = (tipoPagamento) => (tipoPagamento.startsWith('PAG') ? 'ap' : 'titulos');

function lerTitulosOuAp(buffer, tipo) {
  const { chaves, linhas } = comDoisCabecalhos(buffer);
  const col = indices(chaves, tipo);
  const v = (linha, chave) => linha[col[chave]];
  const dados = linhas.filter((l) => /^\d{8,}-\d+/.test(texto(v(l, 'Dados Título/Título'))));
  const trocada = dados.find((l) => oQueE(texto(v(l, 'Tipo Pagamento/Nome'))) !== tipo);
  if (trocada) throw erro400(`esta parece ser a planilha ${NOMES[oQueE(texto(v(trocada, 'Tipo Pagamento/Nome')))]}: envie no campo dela`);
  const nossas = dados.filter((l) => texto(v(l, 'Representante/Código')) === REPRESENTANTE);
  const comum = (l) => ({
    titulo: texto(v(l, 'Dados Título/Título')),
    loja: texto(v(l, 'Terceiro/Código')),
    lojaNome: texto(v(l, 'Terceiro/Nome')),
    grupo: texto(v(l, 'Terceiro Centralizador/Código')),
    grupoNome: texto(v(l, 'Terceiro Centralizador/Nome')),
    saldo: centavos(v(l, 'Valores/Saldo')),
  });
  const deAp = (l) => {
    const ocorrencia = texto(v(l, 'Ocorrência/Ocorrência (RACC)'));
    return {
      ...comum(l),
      assinada: texto(v(l, 'Tipo Pagamento/Assinado')).startsWith('2'),
      // documento da AP: "NFF série/nota ocorrência/devolução"
      nf: texto(v(l, 'Dados Título/Documento')).match(/NFF\s*\d+\/0*(\d+)/)?.[1] ?? '',
      nfd: ocorrencia.match(/NFD:\s*(\d+)/)?.[1] ?? '',
      ocorrencia: ocorrencia.match(/Ocor\.:\s*(\d+)/)?.[1] ?? '',
      lancamento: dia(v(l, 'Dados Título/Data Lançamento')),
    };
  };
  const deTitulo = (l) => ({
    ...comum(l),
    nf: texto(v(l, 'Dados Título/Documento')).replace(/^0+/, ''),
    vencimento: dia(v(l, 'Dados Título/Data Vencimento')),
    parcela: centavos(v(l, 'Valores/Parcela')),
    quitado: centavos(v(l, 'Valores/Quitado')),
    tipoCobranca: texto(v(l, 'Tipo Pagamento/Nome')),
    boleto: texto(v(l, 'Tipo Pagamento/Nome')) === 'COB-BOLETO BANCÁRIO',
  });
  return { linhas: nossas.map(tipo === 'ap' ? deAp : deTitulo), descartadas: dados.length - nossas.length };
}

function lerRa(buffer) {
  const [cabecalho = [], ...linhas] = abaEmLinhas(buffer, 'DADOS');
  const col = indices(cabecalho.map(texto), 'ra');
  const v = (linha, chave) => linha[col[chave]];
  const nossas = linhas.filter((l) => texto(v(l, 'Representante')).includes(`(${REPRESENTANTE})`));
  return {
    linhas: nossas.map((l) => ({
      nfd: texto(v(l, 'NFD Numero')),
      nfOrigem: texto(v(l, 'NF Origem Numero')),
      cliente: texto(v(l, 'Terceiro Nome')),
      valor: centavos(v(l, 'NPrinting2 - Devolucao Valor (R$)')),
      situacao: texto(v(l, 'Devolução Status')),
      dias: Number(v(l, 'Dias em Aberto')) || 0,
      ra: texto(v(l, 'RA Codigo')).replace(/^-$/, ''),
    })),
    descartadas: linhas.length - nossas.length,
  };
}

/** `aceitarVazia`: do e-mail, AP e RA sem linha da HAJAN é notícia (acabou), não arquivo errado. */
export function lerPlanilha(buffer, tipo, { aceitarVazia = false } = {}) {
  if (!DE_CADA[tipo]) throw erro400('tipo de planilha desconhecido');
  const lido = tipo === 'ra' ? lerRa(buffer) : lerTitulosOuAp(buffer, tipo);
  if (!lido.linhas.length && !aceitarVazia) {
    throw erro400(`não achei linhas da HAJAN (${REPRESENTANTE}) nesta planilha ${NOMES[tipo]}; os dados anteriores foram mantidos`);
  }
  return lido;
}
