/** Ordem da lista de cargas: a pessoa escolhe a coluna clicando no título. */
import type { Order } from '../types.ts';
import { proximaEntrega, progressoDoCarro, SITUACOES, situacaoDoCarro } from './visoes.ts';

const VALORES = {
  pedido: (c: Order) => c.number,
  rota: (c: Order) => c.route,
  placas: (c: Order) => c.plates,
  entrega: (c: Order) => c.deliveryDate,
  situacao: (c: Order) => SITUACOES.indexOf(situacaoDoCarro(c)),
  entregas: (c: Order) => progressoDoCarro(c).total,
  proxima: (c: Order) => proximaEntrega(c)?.name,
  kg: (c: Order) => c.totalKg,
};

export type CampoLista = keyof typeof VALORES;
export type OrdemLista = { campo: CampoLista; desc: boolean } | null;

const vazio = (v: unknown) => v === null || v === undefined || v === '';

export function ordenarCarros(carros: Order[], ordem: OrdemLista): Order[] {
  if (!ordem) return carros;
  const valor = VALORES[ordem.campo];
  const sentido = ordem.desc ? -1 : 1;
  return [...carros].sort((a, b) => {
    const x = valor(a);
    const y = valor(b);
    if (vazio(x) || vazio(y)) return Number(vazio(x)) - Number(vazio(y));
    return sentido * (typeof x === 'number' ? x - (y as number) : String(x).localeCompare(String(y), 'pt-BR', { numeric: true }));
  });
}

/** Crescente, depois decrescente, depois volta à ordem original. */
export function proximaOrdem(atual: OrdemLista, campo: CampoLista): OrdemLista {
  if (atual?.campo !== campo) return { campo, desc: false };
  return atual.desc ? null : { campo, desc: true };
}

export const ehOrdemValida = (o: unknown): o is NonNullable<OrdemLista> =>
  typeof o === 'object' && o !== null && Object.hasOwn(VALORES, (o as { campo: string }).campo) && typeof (o as { desc: unknown }).desc === 'boolean';
