/** Lógica pura da tela "Pedidos emitidos": tipo, filtro, agrupamento por dia e resumo de clientes. */

export type TipoEmitido = 'CXS' | 'PCS' | 'CHQ' | 'SPG';
export type FiltroTipo = 'todos' | TipoEmitido;

/** Quanto à frente o histórico olha: o pedido recém-gerado quase sempre ainda vai ser entregue. */
const DIAS_A_FRENTE = 90;

const somarDias = (iso: string, dias: number) =>
  new Date(Date.parse(`${iso}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);

/** Faixa de datas de entrega de cada período do histórico (`hoje` em AAAA-MM-DD). */
export function limitesDosPedidos(periodo: '30d' | 'mes' | 'ano', hoje: string): { de: string; ate: string } {
  const [ano, mes] = hoje.split('-').map(Number);
  if (periodo === 'mes') {
    return { de: `${hoje.slice(0, 7)}-01`, ate: new Date(Date.UTC(ano, mes, 0)).toISOString().slice(0, 10) };
  }
  const frente = somarDias(hoje, DIAS_A_FRENTE);
  if (periodo === 'ano') {
    const fim = `${ano}-12-31`;
    return { de: `${ano}-01-01`, ate: frente > fim ? frente : fim };
  }
  return { de: somarDias(hoje, -30), ate: frente };
}

export const TIPOS_EMITIDOS: TipoEmitido[] = ['CXS', 'PCS', 'CHQ', 'SPG'];

export type ParadaEmitida = { destino: string; cliente: string; cidade: string | null };

type PedidoListado = {
  numero: string;
  tipo: string;
  unidade: string;
  entrega: string | null;
  embarque?: string | null;
  criadoEm?: string | null;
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

export type CampoOrdem = 'entrega' | 'emissao' | 'embarque' | 'numero';
export type Ordem = { campo: CampoOrdem; desc: boolean };

export const CAMPOS_ORDEM: [CampoOrdem, string][] = [
  ['entrega', 'Data de entrega'],
  ['emissao', 'Data de emissão'],
  ['embarque', 'Data de embarque'],
  ['numero', 'Número do pedido'],
];

/** Dia (AAAA-MM-DD, no fuso de quem olha) em que o pedido foi gerado. */
export function diaDaEmissao(criadoEm: string | null | undefined): string | null {
  if (!criadoEm) return null;
  const data = new Date(criadoEm);
  return Number.isNaN(data.getTime()) ? null : data.toLocaleDateString('sv-SE');
}

const valorDe = (pedido: PedidoListado, campo: CampoOrdem): string => {
  // data estragada vale como sem data (toISOString lançaria e derrubaria a tela)
  if (campo === 'emissao') return diaDaEmissao(pedido.criadoEm) ? new Date(pedido.criadoEm as string).toISOString() : '';
  if (campo === 'embarque') return pedido.embarque ?? '';
  if (campo === 'entrega') return pedido.entrega ?? '';
  return '';
};

/** Lista nova na ordem pedida; no empate vale o número, e sem data vai para o fim. */
export function ordenarPedidos<T extends PedidoListado>(pedidos: T[], { campo, desc }: Ordem): T[] {
  const sinal = desc ? -1 : 1;
  return [...pedidos].sort((a, b) => {
    const [x, y] = [valorDe(a, campo), valorDe(b, campo)];
    if (x !== y) {
      if (!x || !y) return x ? -1 : 1;
      return x < y ? -sinal : sinal;
    }
    return (Number(a.numero) - Number(b.numero)) * sinal;
  });
}

/** Agrupa pelo dia do campo, na ordem em que a lista chegou; pedidos sem data ficam num grupo no fim. */
export function agruparPorDia<T extends PedidoListado>(
  pedidos: T[],
  campo: Exclude<CampoOrdem, 'numero'> = 'entrega',
): { data: string | null; pedidos: T[] }[] {
  const grupos = new Map<string | null, T[]>();
  for (const pedido of pedidos) {
    const data = (campo === 'emissao' ? diaDaEmissao(pedido.criadoEm) : pedido[campo]) || null;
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

export function rotuloDia(iso: string | null, semData = 'Sem data de entrega'): string {
  if (!iso) return semData;
  const [ano, mes, dia] = iso.split('-').map(Number);
  const semana = DIAS[new Date(ano, mes - 1, dia).getDay()];
  return `${semana}, ${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}`;
}

export function resumoClientes(clientes: string[], maximo = 1): { visiveis: string[]; restantes: number } {
  const visiveis = clientes.slice(0, maximo);
  return { visiveis, restantes: clientes.length - visiveis.length };
}
