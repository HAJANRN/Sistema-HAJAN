/** Lógica pura da tela "Pedidos emitidos": tipo, filtro, agrupamento por dia e resumo de clientes. */

export type TipoEmitido = 'CXS' | 'PCS' | 'CHQ' | 'SPG';
export type FiltroTipo = 'todos' | TipoEmitido;

export const TIPOS_EMITIDOS: TipoEmitido[] = ['CXS', 'PCS', 'CHQ', 'SPG'];

export type ParadaEmitida = { destino: string; cliente: string; cidade: string | null };

type PedidoListado = {
  numero: string;
  tipo: string;
  unidade: string;
  entrega: string | null;
  clientes: string[];
  paradas?: ParadaEmitida[];
};

export function tipoDoPedido(categoria: string): TipoEmitido | null {
  const valor = categoria.trim().toUpperCase();
  if (valor === 'PÇS' || valor === 'PCS') return 'PCS';
  return (TIPOS_EMITIDOS as string[]).includes(valor) ? (valor as TipoEmitido) : null;
}

export function contarPorTipo(pedidos: PedidoListado[]): Record<FiltroTipo, number> {
  const contagem: Record<FiltroTipo, number> = { todos: pedidos.length, CXS: 0, PCS: 0, CHQ: 0, SPG: 0 };
  for (const pedido of pedidos) {
    const tipo = tipoDoPedido(pedido.tipo);
    if (tipo) contagem[tipo] += 1;
  }
  return contagem;
}

const semAcento = (texto: string) =>
  texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function textoDoPedido(pedido: PedidoListado): string {
  const paradas = (pedido.paradas ?? []).flatMap((p) => [p.destino, p.cliente, p.cidade ?? '']);
  return semAcento([pedido.numero, pedido.unidade, pedido.tipo, ...pedido.clientes, ...paradas].join(' '));
}

export function filtrarPedidos<T extends PedidoListado>(
  pedidos: T[],
  { termo, tipo }: { termo: string; tipo: FiltroTipo },
): T[] {
  const busca = semAcento(termo.trim());
  return pedidos.filter(
    (pedido) =>
      (tipo === 'todos' || tipoDoPedido(pedido.tipo) === tipo) &&
      (!busca || textoDoPedido(pedido).includes(busca)),
  );
}

/** Agrupa pela data de entrega na ordem em que a lista chegou; pedidos sem data ficam num grupo no fim. */
export function agruparPorDia<T extends PedidoListado>(pedidos: T[]): { data: string | null; pedidos: T[] }[] {
  const grupos = new Map<string | null, T[]>();
  for (const pedido of pedidos) {
    const data = pedido.entrega || null;
    grupos.set(data, [...(grupos.get(data) ?? []), pedido]);
  }
  const comData = [...grupos].filter(([data]) => data !== null);
  const semData = grupos.get(null);
  return [
    ...comData.map(([data, lista]) => ({ data, pedidos: lista })),
    ...(semData ? [{ data: null, pedidos: semData }] : []),
  ];
}

const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export function rotuloDia(iso: string | null): string {
  if (!iso) return 'Sem data de entrega';
  const [ano, mes, dia] = iso.split('-').map(Number);
  const semana = DIAS[new Date(ano, mes - 1, dia).getDay()];
  return `${semana}, ${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}`;
}

export function resumoClientes(clientes: string[], maximo = 1): { visiveis: string[]; restantes: number } {
  const visiveis = clientes.slice(0, maximo);
  return { visiveis, restantes: clientes.length - visiveis.length };
}
