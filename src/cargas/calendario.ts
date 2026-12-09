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
  /** Dia da previsão de chegada (ou do agendamento, sem previsão); nos itens "sem agendamento", a data de entrega do pedido. */
  dia: string | null;
  /** Hora da previsão de chegada (HH:MM); null sem previsão. */
  hora: string | null;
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

const itemDe = (pedido: Order, entrega: Delivery, dia: string | null, hora: string | null = null): ItemAgenda => ({
  orderId: pedido.id,
  orderNumber: pedido.number,
  seq: entrega.seq,
  cliente: entrega.name,
  cidade: entrega.city,
  status: entrega.status,
  dia,
  hora,
});

/** Entregas no dia da previsão de chegada (com a hora); sem previsão, no dia do agendamento. Sem nenhum dos dois, ficam de fora. */
export function entregasPrevistas(pedidos: Order[]): ItemAgenda[] {
  return pedidos.flatMap((pedido) =>
    pedido.deliveries.flatMap((entrega) => {
      const [diaPrevisto, hora] = entrega.eta ? entrega.eta.split('T') : [null, null];
      const dia = diaPrevisto || entrega.scheduledAt;
      return dia ? [itemDe(pedido, entrega, dia, diaPrevisto ? hora || null : null)] : [];
    }),
  );
}

/**
 * Entregas de caixaria ainda sem agendamento: agendáveis (não ESC) e não finalizadas. Com `periodo`, só as de
 * pedidos com data de entrega dentro dele (pedidos antigos nunca finalizados ficam de fora).
 */
export function semAgendamento(pedidos: Order[], periodo?: { de: string; ate: string }): ItemAgenda[] {
  return pedidos
    .filter((pedido) => pedido.type === 'CXS')
    .filter((pedido) => !periodo || (pedido.deliveryDate !== null && pedido.deliveryDate >= periodo.de && pedido.deliveryDate <= periodo.ate))
    .flatMap((pedido) =>
      pedido.deliveries
        .filter((entrega) => !entrega.scheduledAt && isSchedulable(entrega.name) && !FINAL_STATUSES.includes(entrega.status))
        .map((entrega) => itemDe(pedido, entrega, pedido.deliveryDate)),
    );
}

const SEM_HORA = '99:99';

/** Hora de chegada (sem hora por último), depois número do pedido e seq. Horas HH:MM comparam como texto. */
function compararItens(a: ItemAgenda, b: ItemAgenda): number {
  const horaA = a.hora ?? SEM_HORA;
  const horaB = b.hora ?? SEM_HORA;
  if (horaA !== horaB) return horaA < horaB ? -1 : 1;
  return a.orderNumber - b.orderNumber || a.seq - b.seq;
}

/** Itens agrupados pelo dia, cada dia ordenado por hora de chegada (sem hora por último), pedido e seq. Itens sem dia ficam de fora. */
export function agruparPorDia(itens: ItemAgenda[]): Map<string, ItemAgenda[]> {
  const grupos = new Map<string, ItemAgenda[]>();
  for (const item of itens) {
    if (!item.dia) continue;
    grupos.set(item.dia, [...(grupos.get(item.dia) ?? []), item]);
  }
  for (const lista of grupos.values()) lista.sort(compararItens);
  return grupos;
}
