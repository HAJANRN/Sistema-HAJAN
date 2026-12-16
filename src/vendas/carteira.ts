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

export function porCliente(pedidos: PedidoDaCarteira[]): ClienteDaCarteira[] {
  const grupos = new Map<string, PedidoDaCarteira[]>();
  for (const p of pedidos) grupos.set(p.cliente, [...(grupos.get(p.cliente) ?? []), p]);
  return [...grupos]
    .sort(([a], [b]) => a.localeCompare(b, 'pt-BR'))
    .map(([cliente, lista]) => ({
      cliente,
      pedidos: lista,
      ...somar(lista),
      comAviso: lista.filter((p) => p.avisos.length).length,
    }));
}
