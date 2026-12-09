/** Regras puras das visões de cargas (lista, quadro e calendário): situação e progresso do carro. */
import { FINAL_STATUSES, isEscDelivery, type Delivery, type Order } from '../types.ts';

export type Situacao = 'a_sair' | 'em_rota' | 'no_cliente' | 'finalizado';

/** Ordem das colunas do quadro. */
export const SITUACOES: Situacao[] = ['a_sair', 'em_rota', 'no_cliente', 'finalizado'];

export const SITUACAO_LABEL: Record<Situacao, string> = {
  a_sair: 'A sair',
  em_rota: 'Em rota',
  no_cliente: 'No cliente',
  finalizado: 'Finalizado',
};

type ComEntregas = Pick<Order, 'deliveries'>;

const finalizada = (entrega: Delivery) => FINAL_STATUSES.includes(entrega.status);

/** Pedido com ao menos uma entrega e todas entregues ou recusadas. */
export const isFinalizado = (pedido: ComEntregas): boolean =>
  pedido.deliveries.length > 0 && pedido.deliveries.every(finalizada);

/** Onde o carro está, olhando todas as entregas. */
export function situacaoDoCarro(pedido: ComEntregas): Situacao {
  if (isFinalizado(pedido)) return 'finalizado';
  const { deliveries } = pedido;
  if (deliveries.some((entrega) => entrega.status === 'no_cliente')) return 'no_cliente';
  if (deliveries.some((entrega) => entrega.status === 'em_rota' || finalizada(entrega))) return 'em_rota';
  return 'a_sair';
}

/** Entregas feitas sobre o total, contando só as controláveis (sem ESC), como o card do "Do dia". */
export function progressoDoCarro(pedido: Pick<Order, 'type' | 'deliveries'>): { feitas: number; total: number } {
  const controlaveis = pedido.deliveries.filter((entrega) => !isEscDelivery(pedido, entrega.name));
  return { feitas: controlaveis.filter(finalizada).length, total: controlaveis.length };
}

/** Primeira entrega ainda não finalizada, na ordem de `seq`. */
export function proximaEntrega(pedido: ComEntregas): Delivery | null {
  const abertas = pedido.deliveries.filter((entrega) => !finalizada(entrega));
  return abertas.reduce<Delivery | null>((menor, atual) => (menor === null || atual.seq < menor.seq ? atual : menor), null);
}
