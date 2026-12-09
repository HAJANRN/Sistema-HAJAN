import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Order } from '../types';

/** Todos os pedidos do banco local; `undefined` enquanto carrega. Atualiza sozinho com o banco. */
export function useCarros(): Order[] | undefined {
  return useLiveQuery(() => db.orders.toArray(), []);
}
