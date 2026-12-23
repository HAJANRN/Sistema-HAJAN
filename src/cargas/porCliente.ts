/** O pedido aberto mostra um bloco por cliente. A mesma regra no servidor: server/cargas/paradas.js. */
import {
  FINAL_STATUSES,
  invoicesForProduct,
  isEscClient,
  isEscDelivery,
  type BillingInvoice,
  type Delivery,
  type DeliveryStatus,
  type Order,
} from '../types.ts';

const chaveDe = (d: Delivery) => {
  const nome = d.name.trim();
  return !nome || nome === 'SEM DESTINO' || isEscClient(nome) ? `linha ${d.seq}` : `${nome}|${d.city.trim()}`;
};

/** Linhas de cada cliente, na ordem da primeira entrega dele. */
export function clientesDaCarga(deliveries: Delivery[]): Delivery[][] {
  const grupos = new Map<string, Delivery[]>();
  for (const d of [...deliveries].sort((a, b) => a.seq - b.seq)) {
    grupos.set(chaveDe(d), [...(grupos.get(chaveDe(d)) ?? []), d]);
  }
  return [...grupos.values()];
}

/**
 * Notas de cada produto do cliente: as da própria linha mandam; só sem elas vale a nota de outra linha dele.
 * Na mesma ordem de `linhas.flatMap(d => d.products)`.
 */
export function notasPorProduto(linhas: Delivery[], notasDe: (d: Delivery) => BillingInvoice[]): BillingInvoice[][] {
  const todas = [...new Map(linhas.flatMap(notasDe).map((n) => [`${n.number}-${n.series}`, n])).values()];
  return linhas.flatMap((d) =>
    (d.products ?? []).map((produto) => {
      const proprias = invoicesForProduct(notasDe(d), produto);
      return proprias.length ? proprias : invoicesForProduct(todas, produto);
    }),
  );
}

/** Desfazer a recusa de uma linha devolve o ponto em que o resto do cliente está. */
export const statusAoDesfazer = (linhas: Delivery[]): DeliveryStatus =>
  linhas.find((d) => d.status !== 'recusado')?.status ?? 'pendente';

/** Recusar vale para tudo; os outros botões não desfazem uma recusa parcial. */
export function alvosDoStatus(linhas: Delivery[], status: DeliveryStatus): Delivery[] {
  if (status === 'recusado') return linhas;
  const vivas = linhas.filter((d) => d.status !== 'recusado');
  return vivas.length ? vivas : linhas;
}

export const statusAtivo = (linhas: Delivery[], status: DeliveryStatus) =>
  alvosDoStatus(linhas, status).every((d) => d.status === status);

/** Cor do bloco: o que ainda falta entregar manda. */
export function statusDoCliente(linhas: Delivery[]): DeliveryStatus {
  const vivas = alvosDoStatus(linhas, 'entregue');
  return (vivas.find((d) => d.status !== 'entregue') ?? vivas[0]).status;
}

/** Cliente que acabou de ser concluído põe todas as linhas do próximo em rota. */
export function proximasEmRota(
  order: Pick<Order, 'type'>,
  antes: Delivery[],
  depois: Delivery[],
  alterados: number[],
): number[] {
  const concluido = (linhas: Delivery[]) => linhas.every((d) => FINAL_STATUSES.includes(d.status));
  const clientes = clientesDaCarga(depois);
  const i = clientes.findIndex((linhas) => linhas.some((d) => alterados.includes(d.seq)));
  if (i < 0 || clientes[i].some((d) => isEscDelivery(order, d.name))) return [];
  const eram = antes.filter((d) => clientes[i].some((c) => c.seq === d.seq));
  if (concluido(eram) || !concluido(clientes[i])) return [];
  const pendentes = (linhas: Delivery[]) =>
    linhas.filter((d) => d.status === 'pendente' && !isEscDelivery(order, d.name)).map((d) => d.seq);
  return clientes.slice(i + 1).map(pendentes).find((seqs) => seqs.length) ?? [];
}
