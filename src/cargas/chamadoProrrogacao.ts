import type { Autorizacao } from './conversaProrrogacao';

/** Texto e datas do e-mail do chamado de prorrogação (2º passo, depois do aval do e-mail de prorrogação). */

export const MAX_PARCELAS = 3;

const MS_POR_DIA = 86_400_000;
const VAZIO = '__';

export interface Parcela {
  valor: number;
  vencimento: string;
  novaData?: string;
  dias?: number;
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
  /** Só quando o operador confirmou quem autorizou. */
  autorizacao?: Autorizacao | null;
}

const ISO_DATA = /^\d{4}-\d{2}-\d{2}$/;

/** Soma dias a uma data ISO (AAAA-MM-DD) em UTC; devolve '' se a data ou o resultado não forem válidos. */
export function somarDias(iso: string, dias: number): string {
  if (!ISO_DATA.test(iso) || !Number.isFinite(dias)) return '';
  const [ano, mes, dia] = iso.split('-').map(Number);
  const inicio = new Date(Date.UTC(ano, mes - 1, dia));
  if (inicio.toISOString().slice(0, 10) !== iso) return '';
  const fim = new Date(inicio.getTime() + dias * MS_POR_DIA);
  if (Number.isNaN(fim.getTime())) return '';
  const resultado = fim.toISOString();
  return ISO_DATA.test(resultado.slice(0, 10)) && resultado[0] !== '+' && resultado[0] !== '-' ? resultado.slice(0, 10) : '';
}

/** Diferença inteira entre duas datas ISO; null para data inválida ou ordem invertida. */
export function diasEntre(inicio: string, fim: string): number | null {
  if (!ISO_DATA.test(inicio) || !ISO_DATA.test(fim)) return null;
  const [anoInicio, mesInicio, diaInicio] = inicio.split('-').map(Number);
  const [anoFim, mesFim, diaFim] = fim.split('-').map(Number);
  const primeiro = Date.UTC(anoInicio, mesInicio - 1, diaInicio);
  const segundo = Date.UTC(anoFim, mesFim - 1, diaFim);
  if (new Date(primeiro).toISOString().slice(0, 10) !== inicio || new Date(segundo).toISOString().slice(0, 10) !== fim) return null;
  const diferenca = (segundo - primeiro) / MS_POR_DIA;
  return Number.isInteger(diferenca) && diferenca >= 0 ? diferenca : null;
}

export const dataBr = (iso: string): string => iso.split('-').reverse().join('/');

export const valorBr = (valor: number): string => {
  const [inteiro, centavos] = valor.toFixed(2).split('.');
  return `${inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${centavos}`;
};

export const MAX_DIAS = 365;

/** No charque a rota do pedido não é a unidade: vale a última digitada. Nos demais, a rota do pedido. */
export const unidadeDoPedido = (tipo: string, rota: string, lembrada: string | null): string =>
  tipo === 'CHQ' || !rota ? (lembrada ?? 'LIN/LIF') : rota;

/** Dias de prorrogação aceitos: inteiro de 1 a MAX_DIAS. */
export const diasValidos = (dias: number): boolean => Number.isInteger(dias) && dias >= 1 && dias <= MAX_DIAS;

/** Números de nota digitados: só dígitos (sem '-' e '.'), sem repetir. */
export function listaDeNotas(texto: string): string[] {
  const numeros = texto
    .split(/[\s,;/]+/)
    .map((parte) => parte.replace(/[-.]/g, ''))
    .filter((parte) => /^\d+$/.test(parte));
  return [...new Set(numeros)];
}

const saudacao = (hora: number) => (hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite');

const dois = (n: number) => String(n).padStart(2, '0');

function linhaParcela(parcela: Parcela, dias: number): string {
  const diasParcela = parcela.dias ?? dias;
  const prorroga = diasParcela > 0;
  const { vencimento } = parcela;
  const nova = prorroga && vencimento ? parcela.novaData || somarDias(vencimento, diasParcela) : '';
  return [
    valorBr(parcela.valor),
    vencimento ? dataBr(vencimento) : VAZIO,
    prorroga ? dois(diasParcela) : VAZIO,
    nova ? dataBr(nova) : VAZIO,
  ].join(' | ');
}

function blocoNota(nota: NotaChamado, dias: number, pedido: string): string[] {
  return [
    `◦ NF JBS ${nota.nota} (${pedido})`,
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
  const cliente = [dados.cliente, dados.codigo].filter(Boolean).join(' – ');
  const arquivos = dados.notas.length;
  const quemAutorizou = dados.autorizacao ? ` por ${dados.autorizacao.nome} em ${dataBr(dados.autorizacao.data)}` : '';
  const assunto = `Chamado Prorrogação NF JBS ${dados.notas.map((n) => n.nota).join(' / ')} (${quem})`;
  const corpo = [
    'Prezados,',
    '',
    `${saudacao(dados.hora ?? 15)}! Favor abrir Chamado p/ solicitar Prorrogação por Atraso na Entrega conforme autorizado${quemAutorizou} vide e-mail anexo:`,
    '',
    `• (${cliente}) (Vide Anexo – Formulário Prorrogação)`,
    '',
    ...dados.notas.flatMap((n) => blocoNota(n, dados.dias, pedido)),
    'Segue anexo:',
    ...dados.notas.map((n) => `01 arquivo c/ NF JBS ${n.nota}`),
    `${dois(arquivos)} ${arquivos === 1 ? 'arquivo' : 'arquivos'} c/ Formulário Prorrogação`,
    'Favor verificar, aguardamos retorno.',
    '',
    'Atenciosamente,',
    dados.assinatura,
  ].join('\n');
  return { assunto, corpo };
}
