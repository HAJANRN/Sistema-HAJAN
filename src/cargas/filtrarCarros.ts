/** Filtro, período e ordem dos carros (pedidos) nas visões de cargas. */
import { combina } from '../filtros.ts';
import { mesDe } from '../filtros.ts';
import { TYPE_ORDER, deliveryHasProduct, type Order, type OrderType } from '../types.ts';
import { situacaoDoPedido, type SituacaoFaturamento } from './faturamento.ts';
import { mondayOf, shiftISO } from '../utils.ts';
import { situacaoDoCarro, type Situacao } from './visoes.ts';

export type Periodo = 'dia' | 'semana' | 'tudo';

export interface FiltroCarros {
  tipo: OrderType | 'todos';
  situacao: Situacao | 'todas';
  pesquisa: string;
  periodo: Periodo;
  /** Data (AAAA-MM-DD) que ancora o período "dia" e "semana". */
  data: string;
  mes?: string | null;
  cliente?: string | null;
  produto?: string | null;
  faturamento?: SituacaoFaturamento | null;
}

const textoDoPedido = (pedido: Order) =>
  [
    pedido.number,
    pedido.route,
    pedido.client,
    pedido.plates,
    pedido.branchInstruction,
    ...(pedido.billing?.invoices ?? []).map((nota) => nota.number),
    ...pedido.deliveries.map((entrega) => `${entrega.name} ${entrega.city}`),
    ...pedido.deliveries.flatMap((entrega) => (entrega.products ?? []).map((item) => `${item.code} ${item.name}`)),
  ].join(' ');

function dentroDoPeriodo(pedido: Order, { periodo, data }: FiltroCarros): boolean {
  if (periodo === 'tudo') return true;
  const entrega = pedido.deliveryDate;
  if (!entrega) return false;
  if (periodo === 'dia') return entrega === data;
  const segunda = mondayOf(data);
  return entrega >= segunda && entrega <= shiftISO(segunda, 6);
}

/** Datas ISO comparam como texto; sem data vai para o fim. */
function compararCarros(a: Order, b: Order): number {
  if (a.deliveryDate !== b.deliveryDate) {
    if (!a.deliveryDate) return 1;
    if (!b.deliveryDate) return -1;
    return a.deliveryDate < b.deliveryDate ? -1 : 1;
  }
  return TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || a.number - b.number;
}

/** Carros que passam pelos filtros, em nova lista ordenada por data de entrega, tipo e número. */
export function filtrarCarros(pedidos: Order[], filtro: FiltroCarros): Order[] {
  return pedidos
    .filter((pedido) => filtro.tipo === 'todos' || pedido.type === filtro.tipo)
    .filter((pedido) => filtro.situacao === 'todas' || situacaoDoCarro(pedido) === filtro.situacao)
    .filter((pedido) => dentroDoPeriodo(pedido, filtro))
    .filter((pedido) => !filtro.mes || mesDe(pedido.deliveryDate) === filtro.mes)
    .filter((pedido) => !filtro.cliente || pedido.deliveries.some((e) => e.name.trim() === filtro.cliente))
    .filter((pedido) => !filtro.produto || pedido.deliveries.some((e) => deliveryHasProduct(e, filtro.produto!)))
    .filter((pedido) => !filtro.faturamento || situacaoDoPedido(pedido) === filtro.faturamento)
    .filter((pedido) => combina(textoDoPedido(pedido), filtro.pesquisa))
    .sort(compararCarros);
}
