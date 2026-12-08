import type { InvoiceKind, Order } from './types';

/** Nota de venda (ou revenda) emitida no ERP: representa um valor a receber do cliente. */
export interface TituloReceber {
  chave: string;
  numero: string;
  serie: string | null;
  emissao: string | null;
  cliente: string;
  pedido: number;
  tipo: InvoiceKind;
  valor: number;
  kg: number;
}

type Nota = NonNullable<Order['billing']>['invoices'][number];

/**
 * Cada nota uma única vez: as revisões de um pedido recebem o mesmo faturamento, e somar por
 * pedido contaria a nota em dobro. Fica ligada à revisão mais nova.
 */
export function notasUnicas(pedidos: Order[]): { pedido: Order; nota: Nota }[] {
  const revisao = (pedido: Order) => Number(String(pedido.revision ?? '').replace(/\D/g, '')) || 0;
  const unicas = new Map<string, { pedido: Order; nota: Nota }>();
  for (const pedido of [...pedidos].sort((a, b) => revisao(b) - revisao(a))) {
    for (const nota of pedido.billing?.invoices ?? []) {
      // o número da NF se repete entre plantas: data e cliente separam uma da outra
      const chave = [nota.number, nota.series, nota.date, nota.clientCode ?? nota.client].join('|');
      if (!unicas.has(chave)) unicas.set(chave, { pedido, nota });
    }
  }
  return [...unicas.values()];
}

export function titulosDe(pedidos: Order[]): TituloReceber[] {
  return notasUnicas(pedidos)
    .filter(({ nota }) => nota.kind !== 'devolucao')
    .map(({ pedido, nota }, indice) => ({
      chave: `${pedido.id}-${nota.number}-${nota.series ?? ''}-${indice}`,
      numero: nota.number,
      serie: nota.series,
      emissao: nota.date ?? pedido.billing?.billedAt ?? null,
      cliente: nota.clientOfficial ?? nota.client ?? pedido.client ?? '—',
      pedido: pedido.number,
      tipo: nota.kind ?? 'venda',
      valor: nota.value,
      kg: nota.kg,
    }));
}
