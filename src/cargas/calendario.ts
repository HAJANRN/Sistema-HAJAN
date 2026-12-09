/** Dados do calendário de cargas: grade do mês e agendamentos por entrega (cliente). */
import { FINAL_STATUSES, type Delivery, type DeliveryStatus, type Order, type OrderType } from '../types.ts';
import { exigeAgendamento } from './agendamento.ts';
import { mondayOf, shiftISO } from '../utils.ts';

export interface ItemAgenda {
  orderId: string;
  orderNumber: number;
  seq: number;
  cliente: string;
  cidade: string;
  status: DeliveryStatus;
  tipo: OrderType;
  /** Cliente que exige agendamento e ainda não foi finalizado: precisa de data. */
  agendavel: boolean;
  /** Entrega ainda não finalizada: pode ser arrastada para outro dia, de qualquer cliente. */
  movel: boolean;
  /** Tem data de agendamento gravada. */
  agendado: boolean;
  /** O servidor avisa que o carro chega depois do agendado. */
  atrasado: boolean;
  /** A previsão de chegada veio do Google Maps, a partir da emissão da nota. */
  viaMaps: boolean;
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
  tipo: pedido.type,
  agendavel: exigeAgendamento(pedido.type, entrega.name) && !FINAL_STATUSES.includes(entrega.status),
  movel: !FINAL_STATUSES.includes(entrega.status),
  agendado: Boolean(entrega.scheduledAt),
  atrasado: entrega.late === true,
  viaMaps: entrega.origemPrevisao === 'maps',
  dia,
  hora,
});

/**
 * Entregas no dia do agendamento, se houver; senão no dia da previsão de chegada. A hora da previsão só vale
 * quando a previsão é do mesmo dia (logo após arrastar, a previsão velha ainda aponta para o dia antigo).
 * Sem nenhum dos dois, ficam de fora.
 */
export function entregasPrevistas(pedidos: Order[]): ItemAgenda[] {
  return pedidos.flatMap((pedido) =>
    pedido.deliveries.flatMap((entrega) => {
      const [diaPrevisto, hora] = entrega.eta ? entrega.eta.split('T') : [null, null];
      const dia = entrega.scheduledAt || diaPrevisto;
      return dia ? [itemDe(pedido, entrega, dia, diaPrevisto === dia ? hora || null : null)] : [];
    }),
  );
}

/**
 * Entregas de clientes que exigem agendamento (caixaria, charque e SPG) ainda sem data e não finalizadas. Com `periodo`, só as de
 * pedidos com data de entrega dentro dele (pedidos antigos nunca finalizados ficam de fora).
 */
export function semAgendamento(pedidos: Order[], periodo?: { de: string; ate: string }): ItemAgenda[] {
  return pedidos
    .filter((pedido) => !periodo || (pedido.deliveryDate !== null && pedido.deliveryDate >= periodo.de && pedido.deliveryDate <= periodo.ate))
    .flatMap((pedido) =>
      pedido.deliveries
        .filter((entrega) => !entrega.scheduledAt && exigeAgendamento(pedido.type, entrega.name) && !FINAL_STATUSES.includes(entrega.status))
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

/**
 * Dia em que soltar o card grava a data; `null` quando não há o que gravar (entrega finalizada, ou já com data nesse mesmo dia).
 * Qualquer entrega não finalizada pode ser movida, para acompanhar onde o carro está; quem ainda não tem data pode ser solto no dia
 * da previsão, que é como se confirma a data.
 */
export function alvoDoArraste(item: ItemAgenda, diaDestino: string): string | null {
  if (!item.movel) return null;
  return !item.agendado || diaDestino !== item.dia ? diaDestino : null;
}

export interface ResumoDoDia {
  total: number;
  concluidas: number;
  aAgendar: number;
  atrasadas: number;
}

/** O que o quadrado do dia mostra: total, quantas já foram concluídas e quantas exigem ação. */
export function resumoDoDia(itens: ItemAgenda[]): ResumoDoDia {
  return {
    total: itens.length,
    concluidas: itens.filter((item) => FINAL_STATUSES.includes(item.status)).length,
    aAgendar: itens.filter((item) => item.agendavel && !item.agendado).length,
    atrasadas: itens.filter((item) => item.atrasado).length,
  };
}

/** Dia que abre selecionado: hoje, se for do mês; senão o primeiro dia do mês com entregas; senão o dia 1. */
export function diaInicial(mes: string, hoje: string, porDia: Map<string, ItemAgenda[]>): string {
  if (hoje.slice(0, 7) === mes) return hoje;
  const comEntregas = [...porDia.keys()].filter((dia) => dia.slice(0, 7) === mes).sort();
  return comEntregas[0] ?? `${mes}-01`;
}

/** "Quarta, 9 de dezembro". */
export function rotuloDoDia(dia: string): string {
  const data = new Date(`${dia}T12:00:00`);
  const semana = data.toLocaleDateString('pt-BR', { weekday: 'long' }).split('-')[0];
  const dataCurta = data.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });
  return `${semana.charAt(0).toUpperCase()}${semana.slice(1)}, ${dataCurta}`;
}

/**
 * Clientes que precisam de data neste mês, na mesma base da grade: os que a grade marca (cada um no dia em que aparece) e, no fim, os
 * sem previsão de chegada, que a grade não consegue mostrar (ficam no dia de entrega do pedido).
 */
export function pendentesDoMes(pedidos: Order[], dias: string[], porDia: Map<string, ItemAgenda[]>): ItemAgenda[] {
  const precisaDeData = (item: ItemAgenda) => item.agendavel && !item.agendado;
  const chave = (item: ItemAgenda) => `${item.orderId}|${item.seq}`;
  const naGrade = dias.flatMap((dia) => (porDia.get(dia) ?? []).filter(precisaDeData));
  const jaPosicionados = new Set([...porDia.values()].flat().map(chave));
  const semPrevisao = semAgendamento(pedidos, { de: dias[0], ate: dias[dias.length - 1] }).filter((item) => !jaPosicionados.has(chave(item)));
  return [...naGrade, ...semPrevisao];
}
