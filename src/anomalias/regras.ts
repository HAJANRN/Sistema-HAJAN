import type { ItemCe } from './ce';
import { totaisItens } from './ce.ts';

export type Etapa =
  | 'aviso'
  | 'ce_enviada'
  | 'ra_recebida'
  | 'ap_recebida'
  | 'desconto_solicitado'
  | 'boleto_enviado'
  | 'encerrada';

export type EtapaAnomalia = Etapa | 'cancelada';

export type TipoAnomalia =
  | 'quebra_peso'
  | 'troca_falta_peca'
  | 'sobra_peso'
  | 'sobra_peca'
  | 'qualidade'
  | 'validade'
  | 'prorrogacao'
  | 'outro';

export const ETAPAS: Etapa[] = [
  'aviso',
  'ce_enviada',
  'ra_recebida',
  'ap_recebida',
  'desconto_solicitado',
  'boleto_enviado',
  'encerrada',
];

export const TIPOS: { valor: TipoAnomalia; rotulo: string }[] = [
  { valor: 'quebra_peso', rotulo: 'Quebra de peso' },
  { valor: 'troca_falta_peca', rotulo: 'Troca / falta de peça' },
  { valor: 'sobra_peso', rotulo: 'Sobra de peso' },
  { valor: 'sobra_peca', rotulo: 'Sobra de peça' },
  { valor: 'qualidade', rotulo: 'Qualidade' },
  { valor: 'validade', rotulo: 'Validade' },
  { valor: 'prorrogacao', rotulo: 'Prorrogação' },
  { valor: 'outro', rotulo: 'Outros' },
];

export interface Anomalia {
  id: number;
  nf: string;
  cliente: string;
  planta: string;
  placa: string;
  motorista: string;
  rota: string;
  tipo: TipoAnomalia;
  peso_faturado: number | null;
  peso_faltante: number | null;
  valor_faturado: number | null;
  valor_pedido: number | null;
  valor_aprovado: number | null;
  ce: string;
  ra: string;
  ap: string;
  /** Data ISO 'YYYY-MM-DD' ou vazio quando não digitada. */
  vencimento_titulo: string;
  etapa: EtapaAnomalia;
  datas: Partial<Record<Etapa, string>>;
  motivo_cancelamento: string;
  observacoes: string;
  criado_em: string;
  /** Campos da CE (bancos antigos podem não ter). */
  pedido?: string;
  transportadora?: string;
  nf_devolucao?: string;
  data_devolucao?: string;
  valor_devolucao?: number | null;
  itens_ce?: ItemCe[];
  /** Produtos da NF, mandados pelo servidor quando a anomalia ainda não tem itens. */
  itens_nota?: ItemCe[];
  /** Valor de cada produto na NF, por código. */
  valores_nota?: Record<string, number>;
  /** Momento em que a JBS deu o ok para a CE (ISO); vazio = ainda sem ok. */
  ok_jbs_em?: string;
  ce_destinatario?: string;
  data_embarque?: string;
  /** Emissão da nota, quando ela está nas notas do Drive. */
  data_faturamento?: string;
  carga?: string;
  motivo_devolucao?: string;
  racc?: string;
  entrega_desc?: string;
  ocorrido?: string;
  revenda?: string;
  anexos?: string;
  /** Quebra (kg) que a JBS reconheceu na resposta. */
  peso_aceito?: number | null;
}

const MS_POR_HORA = 3_600_000;
const MS_POR_DIA = 86_400_000;
const OFFSET_BRASIL_MS = -3 * MS_POR_HORA; // America/Sao_Paulo, sem horário de verão

/** Índice do dia (calendário de Brasília) de um instante. */
export function diaBrasil(agora: Date): number {
  return Math.floor((agora.getTime() + OFFSET_BRASIL_MS) / MS_POR_DIA);
}
const LIMITE_QUEBRA_TOLERADA = 1;

function numeroValido(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}

export function percentualQuebra(pesoFaturado: number, pesoFaltante: number): number | null {
  if (!numeroValido(pesoFaturado) || !numeroValido(pesoFaltante) || pesoFaturado <= 0) return null;
  return (pesoFaltante * 100) / pesoFaturado;
}

export function quebraTolerada(pct: number | null): boolean {
  return pct !== null && numeroValido(pct) && pct < LIMITE_QUEBRA_TOLERADA;
}

export function proximaEtapa(e: EtapaAnomalia): Etapa | null {
  const i = ETAPAS.indexOf(e as Etapa);
  if (i < 0 || i >= ETAPAS.length - 1) return null;
  return ETAPAS[i + 1];
}

function etapaAberta(e: EtapaAnomalia): e is Etapa {
  return e !== 'cancelada' && e !== 'encerrada';
}

function msDaEtapa(a: Anomalia): number | null {
  if (a.etapa === 'cancelada') return null;
  const iso = a.datas[a.etapa];
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

export function diasParada(a: Anomalia, agora: Date): number {
  const desde = msDaEtapa(a);
  if (desde === null) return 0;
  return Math.max(0, Math.floor((agora.getTime() - desde) / MS_POR_DIA));
}

export function atrasada(
  a: Anomalia,
  prazosHoras: Partial<Record<Etapa, number | null>>,
  agora: Date,
): boolean {
  if (!etapaAberta(a.etapa)) return false;
  const prazo = prazosHoras[a.etapa];
  if (prazo === null || prazo === undefined || !numeroValido(prazo)) return false;
  const desde = msDaEtapa(a);
  if (desde === null) return false;
  return (agora.getTime() - desde) / MS_POR_HORA > prazo;
}

function diaUtc(iso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const ms = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(ms) ? null : Math.floor(ms / MS_POR_DIA);
}

export function alertaTitulo(a: Anomalia, diasAlerta: number, agora: Date): boolean {
  const indice = ETAPAS.indexOf(a.etapa as Etapa);
  if (indice < 0 || indice >= ETAPAS.indexOf('boleto_enviado')) return false;
  const vencimento = diaUtc(a.vencimento_titulo);
  if (vencimento === null) return false;
  const hoje = diaBrasil(agora);
  return vencimento - hoje <= diasAlerta;
}

/** O que se pede à JBS: o total dos produtos; anomalia antiga guarda o valor digitado. */
const valorPedido = (a: Anomalia): number =>
  totaisItens(a.itens_ce ?? []).valor || (numeroValido(a.valor_pedido) ? a.valor_pedido : 0);

export interface ResumoPainel {
  paradoPorEtapa: Record<Etapa, number>;
  paradoPorTipo: Record<TipoAnomalia, number>;
  tempoMedioHorasPorEtapa: Partial<Record<Etapa, number>>;
  pedidoMes: number;
}

function somaPorChave<K extends string>(chaves: readonly K[]): Record<K, number> {
  return Object.fromEntries(chaves.map((k) => [k, 0])) as Record<K, number>;
}

function mesmoMesBrasil(iso: string | undefined, agora: Date): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  const a = new Date(d.getTime() + OFFSET_BRASIL_MS);
  const b = new Date(agora.getTime() + OFFSET_BRASIL_MS);
  return a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth();
}

export function resumoPainel(lista: Anomalia[], agora: Date): ResumoPainel {
  const paradoPorEtapa = somaPorChave(ETAPAS);
  const paradoPorTipo = somaPorChave(TIPOS.map((t) => t.valor));
  const acumulado: Partial<Record<Etapa, { soma: number; n: number }>> = {};
  let pedidoMes = 0;

  for (const a of lista) {
    if (etapaAberta(a.etapa)) {
      const valor = valorPedido(a) || (numeroValido(a.valor_faturado) ? a.valor_faturado : 0);
      paradoPorEtapa[a.etapa] += valor;
      paradoPorTipo[a.tipo] += valor;
    }
    ETAPAS.slice(0, -1).forEach((etapa, i) => {
      const de = Date.parse(a.datas[etapa] ?? '');
      const ate = Date.parse(a.datas[ETAPAS[i + 1]] ?? '');
      if (Number.isNaN(de) || Number.isNaN(ate)) return;
      const atual = acumulado[etapa] ?? { soma: 0, n: 0 };
      acumulado[etapa] = { soma: atual.soma + (ate - de) / MS_POR_HORA, n: atual.n + 1 };
    });
    if (mesmoMesBrasil(a.datas.ap_recebida, agora)) pedidoMes += valorPedido(a);
  }

  const tempoMedioHorasPorEtapa: Partial<Record<Etapa, number>> = {};
  for (const etapa of ETAPAS) {
    const acc = acumulado[etapa];
    if (acc) tempoMedioHorasPorEtapa[etapa] = acc.soma / acc.n;
  }
  return { paradoPorEtapa, paradoPorTipo, tempoMedioHorasPorEtapa, pedidoMes };
}
