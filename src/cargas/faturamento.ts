/** Situação de faturamento (nota de venda emitida) e agrupamento das entregas por cliente. */
import { FINAL_STATUSES, invoiceKindOf, invoicesForDelivery, isEscDelivery, type Delivery, type Order } from '../types.ts';

export type SituacaoFaturamento = 'nao_faturado' | 'faturado' | 'finalizado';

export const SITUACOES_FATURAMENTO: SituacaoFaturamento[] = ['nao_faturado', 'faturado', 'finalizado'];

export const SITUACAO_FATURAMENTO_LABEL: Record<SituacaoFaturamento, string> = {
  nao_faturado: 'Não faturado',
  faturado: 'Faturado',
  finalizado: 'Finalizado',
};

const temVenda = (notas: { kind?: 'venda' | 'devolucao' | 'revenda' }[]) =>
  notas.some((nota) => (nota.kind ?? 'venda') === 'venda');

/** Paradas que contam: a ESC não recebe baixa, então não pode segurar o pedido. */
const controladas = (order: Order) => {
  const semEsc = order.deliveries.filter((e) => !isEscDelivery(order, e.name));
  return semEsc.length ? semEsc : order.deliveries;
};

export function situacaoDoPedido(order: Order): SituacaoFaturamento {
  const paradas = controladas(order);
  if (paradas.length && paradas.every((e) => FINAL_STATUSES.includes(e.status))) return 'finalizado';
  const notas = order.billing?.invoices?.length
    ? order.billing.invoices
    : order.deliveries.flatMap((e) => e.notasDrive ?? []);
  return temVenda(notas) ? 'faturado' : 'nao_faturado';
}

export function situacaoDaEntrega(order: Order, delivery: Delivery): SituacaoFaturamento {
  if (FINAL_STATUSES.includes(delivery.status)) return 'finalizado';
  return temVenda(invoicesForDelivery(order, delivery).map((n) => ({ kind: invoiceKindOf(n) })))
    ? 'faturado'
    : 'nao_faturado';
}

/** Quantas das paradas que contam já têm nota de venda. */
export function faturamentoDasEntregas(order: Order): { comNota: number; total: number } {
  const paradas = controladas(order);
  return { comNota: paradas.filter((e) => temVenda(invoicesForDelivery(order, e))).length, total: paradas.length };
}

export interface GrupoDeCliente {
  chave: string;
  nome: string;
  cidade: string;
  entregas: Delivery[];
}

/** Mesmo nome e mesma cidade: filiais de uma rede em cidades diferentes não se misturam. */
/** Em PÇS, as entregas deste grupo são notas de uma parada só? ESC e "SEM DESTINO" não dizem o local. */
export const saoNotas = (order: Order, grupo: GrupoDeCliente): boolean =>
  order.type === 'PCS' && grupo.nome !== 'SEM DESTINO' && !grupo.entregas.some((e) => isEscDelivery(order, e.name));

/** Quantas vezes o caminhão para. */
export function contarParadas(order: Order): number {
  return agruparPorCliente(order.deliveries).reduce((soma, g) => soma + (saoNotas(order, g) ? 1 : g.entregas.length), 0);
}

export function agruparPorCliente(entregas: Delivery[]): GrupoDeCliente[] {
  const grupos = new Map<string, GrupoDeCliente>();
  for (const entrega of entregas) {
    const nome = entrega.name.trim();
    const cidade = entrega.city.trim();
    const chave = `${nome}|${cidade}`;
    const atual = grupos.get(chave);
    grupos.set(chave, { chave, nome, cidade, entregas: [...(atual?.entregas ?? []), entrega] });
  }
  return [...grupos.values()];
}
