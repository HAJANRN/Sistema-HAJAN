import { ehEsc } from './calculo.ts';

interface ComCliente {
  cliente: string;
  destino?: string;
  operacao?: number;
}

/**
 * Entregas no mesmo cliente, destino e operação são uma parada só do caminhão, cada uma com a
 * sua nota fiscal. A ESC fica de fora: o mesmo escritório recebe para clientes finais diferentes.
 * A ordem é a da primeira entrega de cada parada. (O PDF faz a mesma conta em server/emissor/emissorPdf.js.)
 */
export function gruposDeNotas<T extends ComCliente>(entregas: T[]): T[][] {
  const grupos = new Map<string, T[]>();
  entregas.forEach((e, i) => {
    const esc = ehEsc(e.cliente) || ehEsc(e.destino ?? '');
    const chave = esc || !e.cliente ? `#${i}` : JSON.stringify([e.cliente.trim(), (e.destino ?? '').trim(), e.operacao]);
    grupos.set(chave, [...(grupos.get(chave) ?? []), e]);
  });
  return [...grupos.values()];
}
