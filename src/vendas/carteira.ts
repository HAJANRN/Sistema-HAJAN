/** Busca, filtros e agrupamento da aba "PIs da carteira". */
import { combina } from '../filtros.ts';
import type { PedidoDaCarteira } from '../types';

export type FiltroCarteira = 'todos' | 'aviso' | 'repetidos';

const PASSA: Record<FiltroCarteira, (p: PedidoDaCarteira) => boolean> = {
  todos: () => true,
  aviso: (p) => p.avisos.length > 0,
  repetidos: (p) => p.repetidoDe !== null,
};

const textoDoPedido = (p: PedidoDaCarteira) =>
  [p.cliente, p.codigo, p.numero, p.endereco, p.operacao, p.embarque, ...p.produtos].join(' ');

export const filtrarPedidos = (pedidos: PedidoDaCarteira[], busca: string, filtro: FiltroCarteira) =>
  pedidos.filter((p) => PASSA[filtro](p) && combina(textoDoPedido(p), busca));

/** "Baixar as PIs" de um grupo ou de uma busca: os repetidos só saem um a um. */
export const numerosParaBaixar = (pedidos: PedidoDaCarteira[]) => pedidos.filter((p) => !p.repetidoDe).map((p) => p.numero);

export interface ClienteDaCarteira {
  cliente: string;
  pedidos: PedidoDaCarteira[];
  totalValor: number;
  totalKg: number;
  comAviso: number;
}

/** Soma o valor e o peso dos pedidos que geram PI. */
export const somar = (pedidos: PedidoDaCarteira[]) =>
  pedidos
    .filter((p) => !p.repetidoDe)
    .reduce((s, p) => ({ totalValor: s.totalValor + p.totalValor, totalKg: s.totalKg + p.totalKg }), { totalValor: 0, totalKg: 0 });

export interface Periodo {
  de: string;
  ate: string;
}
export type Atalho = 'qualquer' | 'passou' | '7dias' | '30dias';

/** "07/12/2026" → "2026-12-07"; vazio quando o pedido não traz a data. */
const isoDoEmbarque = (p: PedidoDaCarteira) => p.embarque.split('/').reverse().join('-');

const somarDias = (iso: string, dias: number) => {
  const data = new Date(`${iso}T00:00:00Z`);
  data.setUTCDate(data.getUTCDate() + dias);
  return data.toISOString().slice(0, 10);
};

export function periodoDoAtalho(atalho: Atalho, hoje: string): Periodo {
  if (atalho === 'passou') return { de: '', ate: somarDias(hoje, -1) };
  if (atalho === '7dias') return { de: hoje, ate: somarDias(hoje, 6) };
  if (atalho === '30dias') return { de: hoje, ate: somarDias(hoje, 29) };
  return { de: '', ate: '' };
}

export const noPeriodo = <T extends PedidoDaCarteira>(pedidos: T[], { de, ate }: Periodo): T[] => {
  if (!de && !ate) return pedidos;
  return pedidos.filter((p) => {
    const data = isoDoEmbarque(p);
    return data !== '' && (!de || data >= de) && (!ate || data <= ate);
  });
};

export function opcoesDeClientes(pedidos: PedidoDaCarteira[]) {
  return porCliente(pedidos).map((g) => ({ valor: g.cliente, texto: g.cliente, contagem: g.pedidos.length }));
}

export type Ordem = 'cliente' | 'embarque' | 'embarque-desc' | 'valor' | 'valor-menor' | 'peso';

export const ORDENS: { id: Ordem; rotulo: string }[] = [
  { id: 'cliente', rotulo: 'Cliente (A–Z)' },
  { id: 'embarque', rotulo: 'Embarque mais cedo' },
  { id: 'embarque-desc', rotulo: 'Embarque mais tarde' },
  { id: 'valor', rotulo: 'Maior valor' },
  { id: 'valor-menor', rotulo: 'Menor valor' },
  { id: 'peso', rotulo: 'Maior peso' },
];

/** Datas iguais empatam; sem data vai para o fim nos dois sentidos. */
const porData = (a: string, b: string, sentido: 1 | -1) => (a === b ? 0 : !a ? 1 : !b ? -1 : a.localeCompare(b) * sentido);

const ENTRE_PEDIDOS: Record<Ordem, (a: PedidoDaCarteira, b: PedidoDaCarteira) => number> = {
  cliente: () => 0,
  embarque: (a, b) => porData(isoDoEmbarque(a), isoDoEmbarque(b), 1),
  'embarque-desc': (a, b) => porData(isoDoEmbarque(a), isoDoEmbarque(b), -1),
  valor: (a, b) => b.totalValor - a.totalValor,
  'valor-menor': (a, b) => a.totalValor - b.totalValor,
  peso: (a, b) => b.totalKg - a.totalKg,
};

/** Entre clientes: pela data do primeiro pedido já ordenado, ou pela soma do grupo. */
const ENTRE_CLIENTES: Record<Ordem, (a: ClienteDaCarteira, b: ClienteDaCarteira) => number> = {
  cliente: () => 0,
  embarque: (a, b) => ENTRE_PEDIDOS.embarque(a.pedidos[0], b.pedidos[0]),
  'embarque-desc': (a, b) => ENTRE_PEDIDOS['embarque-desc'](a.pedidos[0], b.pedidos[0]),
  valor: (a, b) => b.totalValor - a.totalValor,
  'valor-menor': (a, b) => a.totalValor - b.totalValor,
  peso: (a, b) => b.totalKg - a.totalKg,
};

export function porCliente(pedidos: PedidoDaCarteira[], ordem: Ordem = 'cliente'): ClienteDaCarteira[] {
  const grupos = new Map<string, PedidoDaCarteira[]>();
  for (const p of pedidos) grupos.set(p.cliente, [...(grupos.get(p.cliente) ?? []), p]);
  return [...grupos]
    .map(([cliente, lista]) => ({
      cliente,
      pedidos: [...lista].sort(ENTRE_PEDIDOS[ordem]),
      ...somar(lista),
      comAviso: lista.filter((p) => p.avisos.length).length,
    }))
    .sort((a, b) => ENTRE_CLIENTES[ordem](a, b) || a.cliente.localeCompare(b.cliente, 'pt-BR'));
}
