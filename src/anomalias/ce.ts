/** Monta o texto do e-mail de CE (Comunicação Externa) enviado à JBS. */

import { TIPOS, type TipoAnomalia } from './regras.ts';

export interface ItemCe {
  produto: string;
  faturado_kg: number | null;
  quebra_kg: number | null;
  preco: number | null;
}

export interface DadosCe {
  ce?: string;
  nf: string;
  pedido?: string;
  planta?: string;
  cliente: string;
  placa?: string;
  motorista?: string;
  transportadora?: string;
  valor_faturado?: number | null;
  nf_devolucao?: string;
  data_devolucao?: string;
  valor_devolucao?: number | null;
  itens_ce?: ItemCe[];
  /** Momento do ok da JBS (ISO); vazio = o ok não chegou. */
  ok_jbs_em?: string;
  ce_destinatario?: string;
  data_embarque?: string;
  carga?: string;
  motivo_devolucao?: string;
  /** O tipo da anomalia é o motivo que vai no e-mail. */
  tipo?: TipoAnomalia;
  racc?: string;
  entrega_desc?: string;
  ocorrido?: string;
  revenda?: string;
  /** Uma linha por anexo; vazio usa a lista padrão. */
  anexos?: string;
  /** Nomes dos arquivos anexados, que entram na lista padrão. */
  arquivos?: string[];
}

const VAZIO = '___';
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const FUSO_BRASIL_MS = 3 * 60 * 60 * 1000;

const ou = (valor: string | undefined | null) => (valor && valor.trim() ? valor.trim() : VAZIO);
const num = (n: number | null | undefined) => (typeof n === 'number' && Number.isFinite(n) ? n : 0);
const fmt = (n: number, casas: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
const reais = (n: number | null | undefined) => `R$ ${fmt(num(n), 2)}`;
const dataBr = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('/') : VAZIO);

/** "17/12/2026 12:30", no horário de Brasília. */
function dataHoraBr(agora: Date): string {
  const d = new Date(agora.getTime() - FUSO_BRASIL_MS);
  const dois = (n: number) => String(n).padStart(2, '0');
  return `${dois(d.getUTCDate())}/${dois(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${dois(d.getUTCHours())}:${dois(d.getUTCMinutes())}`;
}

function dataPorExtenso(agora: Date): string {
  const d = new Date(agora.getTime() - FUSO_BRASIL_MS);
  return `${String(d.getUTCDate()).padStart(2, '0')} de ${MESES[d.getUTCMonth()]} de ${d.getUTCFullYear()}`;
}

/** Lista de anexos quando a equipe não digitou outra. */
export function anexosPadrao(a: DadosCe): string {
  return [
    `NF Devolução nº ${ou(a.nf_devolucao)}`,
    `NF JBS nº ${ou(a.nf)}`,
    'Registro de Pesagem',
    ...(a.arquivos ?? []),
  ].join('\n');
}

const valorItem = (i: ItemCe) => Math.round(num(i.quebra_kg) * num(i.preco) * 100) / 100;
const percentual = (quebra: number, faturado: number) => (faturado > 0 ? Math.round((quebra / faturado) * 10000) / 100 : 0);

export function totaisItens(itens: ItemCe[]) {
  const faturado_kg = itens.reduce((s, i) => s + num(i.faturado_kg), 0);
  const quebra_kg = itens.reduce((s, i) => s + num(i.quebra_kg), 0);
  const valor = Math.round(itens.reduce((s, i) => s + valorItem(i), 0) * 100) / 100;
  return { faturado_kg, quebra_kg, valor, percentual: percentual(quebra_kg, faturado_kg) };
}

/** Valor de devolução escrito à mão. Null quando é a própria soma da quebra, que o sistema calcula. */
export const devolucaoDigitada = (salvo: number | null | undefined, itens: ItemCe[]): number | null =>
  salvo == null || Math.abs(salvo - totaisItens(itens).valor) < 0.005 ? null : salvo;

export function montarCe(a: DadosCe, agora = new Date()): { assunto: string; corpo: string } {
  const itens = a.itens_ce ?? [];
  const assunto = `CE nº ${ou(a.ce)} - Irregularidade NF JBS ${ou(a.nf)} (Pedido Hajan nº ${ou(a.pedido)})`;
  // os produtos da nota vêm todos preenchidos: no e-mail entram os que têm quebra
  const comQuebra = itens.filter((i) => num(i.quebra_kg) > 0);
  const linhasItens = (comQuebra.length ? comQuebra : itens).map(
    (i) =>
      `${ou(i.produto)}: faturado ${fmt(num(i.faturado_kg), 3)} kg, quebra ${fmt(num(i.quebra_kg), 3)} kg ` +
      `(${fmt(percentual(num(i.quebra_kg), num(i.faturado_kg)), 2)}%) x ${reais(i.preco)} = ${reais(valorItem(i))}`,
  );
  const corpo = [
    `CE nº ${ou(a.ce)}\tNatal, ${dataPorExtenso(agora)}`,
    'A: JBS (Friboi)',
    `At. Sr. ${ou(a.ce_destinatario).replace(/^sr\.?\s+/i, '')}`,
    `Ref. Irregularidade NF JBS ${ou(a.nf)} (Pedido Hajan nº ${ou(a.pedido)})`,
    '',
    'Segue Irregularidade:',
    `Embarque ${ou(a.planta)} ${dataBr(a.data_embarque)}.`,
    `Placa ${ou(a.placa)} – ${ou(a.motorista)} (${ou(a.transportadora)})`,
    '',
    `NF JBS ${ou(a.nf)} de ${dataBr(a.data_embarque)}: ${reais(a.valor_faturado)}`,
    `NF Devolução ${ou(a.nf_devolucao)} de ${dataBr(a.data_devolucao)}: ${reais(a.valor_devolucao)}`,
    `Motivo Devolução: ${ou(TIPOS.find((t) => t.valor === a.tipo)?.rotulo)}`,
    `RACC: ${ou(a.racc)}`,
    '',
    `Cliente: ${ou(a.cliente)}`,
    '',
    ...linhasItens,
    `TOTAL ${reais(totaisItens(itens).valor)}`,
    '',
    'Segue:',
    a.anexos?.trim() || anexosPadrao(a),
    '',
    ...(a.ok_jbs_em?.trim() ? [] : [`Observação: o ok da JBS não chegou até ${dataHoraBr(agora)}.`, '']),
    'Favor verificar, aguardamos retorno.',
    '',
    'Atenciosamente,',
  ].join('\n');
  return { assunto, corpo };
}
