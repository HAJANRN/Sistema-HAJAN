import { faltaInstrucao } from '../semInstrucao.ts';
import { FINAL_STATUSES, TYPE_ORDER, isEscDelivery, type DeliveryStatus, type Order, type OrderType } from '../types.ts';
import type { Anomalia } from '../anomalias/regras.ts';

const JANELA_DIAS = 30;

export interface ItemAlerta {
  chave: string;
  titulo: string;
  detalhe: string;
  /** 'YYYY-MM-DD' que ordena a lista (mais antigo primeiro). */
  data: string;
  /** Pedido a abrir; anomalia não tem. */
  pedidoId: string | null;
}

export interface Contagem {
  total: number;
  porStatus: Record<DeliveryStatus, number>;
}

const somaDias = (iso: string, dias: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
const segundaDe = (iso: string) => somaDias(iso, -((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7));

const contagemVazia = (): Contagem => ({ total: 0, porStatus: { pendente: 0, em_rota: 0, no_cliente: 0, entregue: 0, recusado: 0 } });

const porData = (a: ItemAlerta, b: ItemAlerta) => a.data.localeCompare(b.data) || a.chave.localeCompare(b.chave);

const entregasDoPedido = (pedido: Order) => {
  const n = pedido.deliveries.filter((e) => !isEscDelivery(pedido, e.name)).length;
  return `${n} ${n === 1 ? 'entrega' : 'entregas'}`;
};

/** O que o painel mostra: os quatro alertas, o dia de hoje e a semana (segunda a domingo). */
export function montarPainel(pedidos: Order[], anomalias: Anomalia[] | null, hoje: string) {
  const desde = somaDias(hoje, -JANELA_DIAS);
  const semana = Array.from({ length: 7 }, (_, i) => ({ dia: somaDias(segundaDe(hoje), i), ...contagemVazia() }));
  const deHoje = contagemVazia();
  const atrasadas: ItemAlerta[] = [];
  const semAtualizacao: ItemAlerta[] = [];
  const semInstrucao = new Map<string, ItemAlerta>();

  for (const pedido of pedidos) {
    const data = pedido.deliveryDate;
    if (!data) continue;
    const rotulo = `${pedido.type} ${pedido.number} ${pedido.route}`;
    // sem instrução vale também para o que ainda vai entregar: é antes da entrega que ela falta
    if (data >= desde && faltaInstrucao(pedido)) {
      semInstrucao.set(`${pedido.number}|${pedido.route}`, {
        chave: pedido.id,
        titulo: rotulo,
        detalhe: entregasDoPedido(pedido),
        data,
        pedidoId: pedido.id,
      });
    }
    const dia = semana.find((d) => d.dia === data);
    for (const entrega of pedido.deliveries) {
      if (isEscDelivery(pedido, entrega.name)) continue;
      for (const contagem of [dia, data === hoje ? deHoje : undefined]) {
        if (!contagem) continue;
        contagem.total += 1;
        contagem.porStatus[entrega.status] += 1;
      }
      if (data < desde || data >= hoje) continue;
      const lista = entrega.status === 'pendente' ? semAtualizacao
        : entrega.status === 'em_rota' || entrega.status === 'no_cliente' ? atrasadas
          : null;
      lista?.push({
        chave: `${pedido.id}|${entrega.seq}`,
        titulo: entrega.name,
        detalhe: rotulo,
        data,
        pedidoId: pedido.id,
      });
    }
  }

  const abertas = anomalias
    ?.filter((a) => a.etapa !== 'encerrada' && a.etapa !== 'cancelada')
    .map((a) => ({ chave: String(a.id), titulo: a.cliente || `NF ${a.nf}`, detalhe: `NF ${a.nf}`, data: a.criado_em.slice(0, 10), pedidoId: null }))
    .sort(porData);

  return {
    alertas: {
      atrasadas: atrasadas.sort(porData),
      semAtualizacao: semAtualizacao.sort(porData),
      semInstrucao: [...semInstrucao.values()].sort(porData),
      anomalias: abertas ?? null,
    },
    hoje: deHoje,
    semana,
  };
}

/** Peso dos pedidos: o total gravado; sem ele, a soma das entregas; sem ela, o faturado. */
export function pesoDoPeriodo(pedidos: Order[]) {
  let kg = 0;
  let semPeso = 0;
  for (const pedido of pedidos) {
    const peso = [pedido.totalKg, pedido.deliveries.reduce((s, e) => s + (e.weightKg ?? 0), 0), pedido.billing?.kg]
      .find((kg) => (kg ?? 0) > 0) ?? 0;
    if (peso > 0) kg += peso;
    else semPeso += 1;
  }
  return { kg, semPeso };
}

/** Totais do período escolhido; como no resto do painel, entregas ESC ficam fora. */
export function resumoDoPeriodo(pedidos: Order[]) {
  const porTipo = new Map<OrderType, { pedidos: number; entregas: number; finalizadas: number }>();
  let entregas = 0;
  let finalizadas = 0;
  for (const pedido of pedidos) {
    const validas = pedido.deliveries.filter((e) => !isEscDelivery(pedido, e.name));
    const feitas = validas.filter((e) => FINAL_STATUSES.includes(e.status)).length;
    const antes = porTipo.get(pedido.type) ?? { pedidos: 0, entregas: 0, finalizadas: 0 };
    porTipo.set(pedido.type, { pedidos: antes.pedidos + 1, entregas: antes.entregas + validas.length, finalizadas: antes.finalizadas + feitas });
    entregas += validas.length;
    finalizadas += feitas;
  }
  return {
    pedidos: pedidos.length,
    entregas,
    finalizadas,
    ...pesoDoPeriodo(pedidos),
    porTipo: [...porTipo.entries()].sort(([a], [b]) => TYPE_ORDER[a] - TYPE_ORDER[b]).map(([tipo, n]) => ({ tipo, ...n })),
  };
}
