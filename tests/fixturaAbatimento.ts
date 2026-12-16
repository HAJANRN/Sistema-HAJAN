/** Planilhas fictícias no mesmo desenho das da JBS: AP e posição com duas linhas de cabeçalho. */
import XLSX from 'xlsx';

export interface LinhaFalsa {
  titulo?: string;
  representante?: number;
  loja?: number;
  grupo?: number;
  tipo?: string;
  assinado?: string;
  saldo?: number;
  ocorrencia?: string;
  documento?: string;
  vencimento?: string;
  parcela?: number;
  quitado?: number;
}

const serial = (iso: string) => (Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86400000;

/** Só o primeiro nome de cada grupo vai na 1ª linha; os nomes se repetem entre grupos. */
const GRUPOS: [string, string[]][] = [
  ['Dados Título', ['Título', 'Data Vencimento Original', 'Data Vencimento', 'Data Lançamento', 'Documento']],
  ['Ocorrência', ['Ocorrência (RACC)']],
  ['Terceiro', ['Código', 'Nome']],
  ['Terceiro Centralizador', ['Código', 'Nome']],
  ['Tipo Pagamento', ['Código', 'Nome', 'Assinado']],
  ['Representante', ['Código', 'Nome']],
  ['Valores', ['Qtde. Verba', 'Parcela', 'Quitado', 'Saldo']],
  ['Valores (Indexado)', ['Parcela', 'Saldo', 'Quitado']],
];

function valoresDa(l: LinhaFalsa, tipoPadrao: string): Record<string, unknown> {
  const saldo = l.saldo ?? 100;
  const loja = l.loja ?? 500;
  return {
    'Dados Título/Título': l.titulo ?? '0100000001-001',
    'Dados Título/Data Vencimento': serial(l.vencimento ?? '2026-12-22'),
    'Dados Título/Data Lançamento': serial('2026-12-01'),
    'Dados Título/Documento': l.documento ?? '000123',
    'Ocorrência/Ocorrência (RACC)': l.ocorrencia ?? 'Ocor.:1000001 | Data: 01/12/2026 | R$ 1,00 | NFD: 11111',
    'Terceiro/Código': loja,
    'Terceiro/Nome': `LOJA ${loja}`,
    'Terceiro Centralizador/Código': l.grupo ?? 900,
    'Terceiro Centralizador/Nome': `GRUPO ${l.grupo ?? 900}`,
    'Tipo Pagamento/Nome': l.tipo ?? tipoPadrao,
    'Tipo Pagamento/Assinado': l.assinado ?? '2-ASSINADO',
    'Representante/Código': l.representante ?? 1677169,
    'Valores/Parcela': l.parcela ?? saldo,
    'Valores/Quitado': l.quitado ?? 0,
    'Valores/Saldo': saldo,
    'Valores (Indexado)/Saldo': 0,
  };
}

const arquivo = (abas: [string, unknown[][]][]): Buffer => {
  const wb = XLSX.utils.book_new();
  for (const [nome, linhas] of abas) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linhas), nome);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
};

function planilha(linhas: LinhaFalsa[], tipoPadrao: string, sem?: string): Buffer {
  const chaves: string[] = [];
  const grupos: string[] = [];
  const nomes: string[] = [];
  for (const [grupo, colunas] of GRUPOS) {
    colunas.forEach((nome, i) => {
      chaves.push(`${grupo}/${nome}`);
      grupos.push(i === 0 ? grupo : '');
      nomes.push(`${grupo}/${nome}` === sem ? 'outra coisa' : nome);
    });
  }
  const dados = linhas.map((l) => {
    const valores = valoresDa(l, tipoPadrao);
    return chaves.map((c) => valores[c] ?? '');
  });
  const total = chaves.map((c) => (c === 'Valores/Saldo' ? 999999 : ''));
  return arquivo([['Sheet', [grupos, nomes, ...dados, total]]]);
}

export const planilhaAp = (linhas: LinhaFalsa[], opcoes: { sem?: string } = {}) =>
  planilha(linhas, 'PAG-DESCONTOS NAS VENDAS/DEV.', opcoes.sem);

export const planilhaTitulos = (linhas: LinhaFalsa[]) => planilha(linhas, 'COB-BOLETO BANCÁRIO');

export interface RaFalsa {
  representante?: string;
  ra?: string;
  valor?: number;
}

export function planilhaRa(linhas: RaFalsa[]): Buffer {
  const cabecalho = ['Representante', 'Terceiro Nome', 'NFD Numero', 'NF Origem Numero', 'NPrinting2 - Devolucao Valor (R$)', 'Devolução Status', 'Dias em Aberto', 'RA Codigo'];
  const dados = linhas.map((l) => [l.representante ?? 'HAJAN EXEMPLO (1677169)', 'LOJA 500', 11111, '000123', l.valor ?? 10.5, 'NFD sem Processo', 3, l.ra ?? '-']);
  return arquivo([['Resumo', [['outra aba']]], ['DADOS', [cabecalho, ...dados]]]);
}
