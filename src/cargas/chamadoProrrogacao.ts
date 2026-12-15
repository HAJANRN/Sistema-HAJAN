/** Texto e datas do e-mail do chamado de prorrogação (2º passo, depois do aval do e-mail de prorrogação). */

export const MAX_PARCELAS = 3;

const MS_POR_DIA = 86_400_000;
const VAZIO = '__';

export interface Parcela {
  valor: number;
  vencimento: string;
}

export interface NotaChamado {
  nota: string;
  parcelas: Parcela[];
}

export interface DadosChamado {
  apelido: string;
  cliente: string;
  codigo: string;
  notas: NotaChamado[];
  dias: number;
  tipo: string;
  numero: number | string;
  unidade: string;
  assinatura: string;
  hora?: number;
}

/** Soma dias a uma data ISO (AAAA-MM-DD) em UTC, sem depender do fuso da máquina. */
export function somarDias(iso: string, dias: number): string {
  const [ano, mes, dia] = iso.split('-').map(Number);
  return new Date(Date.UTC(ano, mes - 1, dia) + dias * MS_POR_DIA).toISOString().slice(0, 10);
}

export const dataBr = (iso: string): string => iso.split('-').reverse().join('/');

export const valorBr = (valor: number): string => {
  const [inteiro, centavos] = valor.toFixed(2).split('.');
  return `${inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${centavos}`;
};

const saudacao = (hora: number) => (hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite');

const dois = (n: number) => String(n).padStart(2, '0');

function linhaParcela(parcela: Parcela, dias: number): string {
  const prorroga = dias > 0;
  const { vencimento } = parcela;
  return [
    valorBr(parcela.valor),
    vencimento ? dataBr(vencimento) : VAZIO,
    prorroga ? dois(dias) : VAZIO,
    prorroga && vencimento ? dataBr(somarDias(vencimento, dias)) : VAZIO,
  ].join(' | ');
}

function blocoNota(nota: NotaChamado, dias: number, pedido: string): string[] {
  return [
    `NF JBS ${nota.nota} (${pedido})`,
    'Valor | Data Vencimento | dias a prorrogar | Nova Data Vencimento',
    ...nota.parcelas.map((p) => linhaParcela(p, dias)),
    '',
  ];
}

export function montarChamado(dados: DadosChamado): { assunto: string; corpo: string } {
  if (dados.notas.some((n) => n.parcelas.length > MAX_PARCELAS)) {
    throw new Error(`Cada nota aceita no máximo ${MAX_PARCELAS} parcelas.`);
  }
  const quem = [dados.apelido, dados.codigo].filter(Boolean).join(' – ');
  const pedido = ['Pedido', dados.tipo, 'nº', dados.numero, dados.unidade.trim()].filter(Boolean).join(' ');
  const cliente = dados.codigo ? `${dados.cliente} (${dados.codigo})` : dados.cliente;
  const arquivos = dados.notas.length;
  const assunto = `Chamado Prorrogação NF JBS ${dados.notas.map((n) => n.nota).join(' / ')} (${quem})`;
  const corpo = [
    'Prezados,',
    '',
    `${saudacao(dados.hora ?? 15)}! Favor abrir Chamado p/ solicitar Prorrogação por Atraso na Entrega conforme autorizado vide e-mail anexo:`,
    '',
    cliente,
    '',
    ...dados.notas.flatMap((n) => blocoNota(n, dados.dias, pedido)),
    'Segue anexo:',
    ...dados.notas.map((n) => `01 arquivo c/ NF JBS ${n.nota}`),
    `${dois(arquivos)} arquivos c/ Formulário Prorrogação`,
    'Favor verificar, aguardamos retorno.',
    '',
    'Atenciosamente,',
    dados.assinatura,
  ].join('\n');
  return { assunto, corpo };
}
