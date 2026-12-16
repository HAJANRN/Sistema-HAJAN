/** Qual pedido leva o selo de prorrogação: registros do sistema e a planilha de devoluções. */
export type EstadoSelo = 'pendente' | 'prorrogado';

export interface ItemSelo {
  /** Vazio quando a planilha não traz o número do pedido: aí vale a nota. */
  tipo: string;
  numero: string;
  rota: string;
  nota: string;
  estado: EstadoSelo;
}

export interface PedidoDoSelo {
  type: string;
  number: number | string;
  route: string;
  billing?: { invoices: Array<{ number: string }> } | null;
}

/** Só a caixaria repete número entre unidades; charque e SPG têm rota diferente na planilha. */
const mesmaRota = (tipo: string, a: string, b: string) => tipo === 'CHQ' || tipo === 'SPG' || a === b;

export function estadoDoSelo(itens: ItemSelo[], pedido: PedidoDoSelo): EstadoSelo | null {
  const rota = pedido.route.trim().toUpperCase();
  const notas = new Set((pedido.billing?.invoices ?? []).map((n) => Number(n.number)));
  const doPedido = itens.filter((i) =>
    i.tipo
      ? i.tipo === pedido.type && Number(i.numero) === Number(pedido.number) && mesmaRota(i.tipo, i.rota, rota)
      : i.rota === rota && Boolean(i.nota) && notas.has(Number(i.nota)),
  );
  if (!doPedido.length) return null;
  return doPedido.some((i) => i.estado === 'pendente') ? 'pendente' : 'prorrogado';
}
