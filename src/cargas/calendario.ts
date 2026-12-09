/** Dados do calendário de cargas: grade do mês e agendamentos por entrega (cliente). */
import { FINAL_STATUSES, isSchedulable, type Delivery, type DeliveryStatus, type Order } from '../types.ts';
import { mondayOf, shiftISO } from '../utils.ts';

export interface ItemAgenda {
  orderId: string;
  orderNumber: number;
  seq: number;
  cliente: string;
  cidade: string;
  status: DeliveryStatus;
  /** Dia agendado; nos itens "sem agendamento", a data de entrega prevista do pedido. */
  dia: string | null;
}

/** Mês (AAAA-MM) `delta` meses depois (ou antes, se negativo) de `mes`. */
export function mesVizinho(mes: string, delta: number): string {
  const [ano, numero] = mes.split('-').map(Number);
  const total = ano * 12 + (numero - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/** Dias da grade do mês: semanas completas, de segunda a domingo, incluindo dias dos meses vizinhos. */
export function diasDoMes(mes: string): string[] {
  const inicio = mondayOf(`${mes}-01`);
  const ultimoDia = shiftISO(`${mesVizinho(mes, 1)}-01`, -1);
  const fim = shiftISO(mondayOf(ultimoDia), 6);
  const dias: string[] = [];
  for (let dia = inicio; dia <= fim; dia = shiftISO(dia, 1)) dias.push(dia);
  return dias;
}

const itemDe = (pedido: Order, entrega: Delivery, dia: string | null): ItemAgenda => ({
  orderId: pedido.id,
  orderNumber: pedido.number,
  seq: entrega.seq,
  cliente: entrega.name,
  cidade: entrega.city,
  status: entrega.status,
  dia,
});

/** Toda entrega que tem data de agendamento. */
export function entregasAgendadas(pedidos: Order[]): ItemAgenda[] {
  return pedidos.flatMap((pedido) =>
    pedido.deliveries.filter((entrega) => entrega.scheduledAt).map((entrega) => itemDe(pedido, entrega, entrega.scheduledAt)),
  );
}

/** Entregas de caixaria ainda sem agendamento: agendáveis (não ESC) e não finalizadas. */
export function semAgendamento(pedidos: Order[]): ItemAgenda[] {
  return pedidos
    .filter((pedido) => pedido.type === 'CXS')
    .flatMap((pedido) =>
      pedido.deliveries
        .filter((entrega) => !entrega.scheduledAt && isSchedulable(entrega.name) && !FINAL_STATUSES.includes(entrega.status))
        .map((entrega) => itemDe(pedido, entrega, pedido.deliveryDate)),
    );
}

/** Itens agrupados pelo dia, cada dia ordenado por número do pedido e seq. Itens sem dia ficam de fora. */
export function agruparPorDia(itens: ItemAgenda[]): Map<string, ItemAgenda[]> {
  const grupos = new Map<string, ItemAgenda[]>();
  for (const item of itens) {
    if (!item.dia) continue;
    grupos.set(item.dia, [...(grupos.get(item.dia) ?? []), item]);
  }
  for (const lista of grupos.values()) lista.sort((a, b) => a.orderNumber - b.orderNumber || a.seq - b.seq);
  return grupos;
}
