import { ehEsc } from '../emissor/emissorRegras.js';

/**
 * Entregas de uma carga de PÇS no mesmo cliente e cidade são uma parada do caminhão, cada uma com a
 * sua nota. ESC e "SEM DESTINO" não dizem o local e não se juntam. (A tela: src/cargas/faturamento.ts.)
 */
const chaveDe = (entrega) => {
  const nome = String(entrega.name ?? '').trim();
  return !nome || nome === 'SEM DESTINO' || ehEsc(nome) ? null : `${nome}|${String(entrega.city ?? '').trim()}`;
};

/** Mesmo cliente e cidade, em qualquer tipo de carga (a tela: src/cargas/porCliente.ts). */
export const mesmoCliente = (a, b) => Boolean(a && b) && chaveDe(a) !== null && chaveDe(a) === chaveDe(b);

/** Linhas de cada cliente, na ordem da primeira entrega dele. */
export function clientesDaCarga(entregas) {
  const clientes = [];
  for (const entrega of [...entregas].sort((a, b) => a.seq - b.seq)) {
    const cliente = clientes.find((linhas) => mesmoCliente(linhas[0], entrega));
    if (cliente) cliente.push(entrega);
    else clientes.push([entrega]);
  }
  return clientes;
}

/** A rota do caminhão: cada cliente é visitado uma vez só. */
export const ordemDeEntrega = (entregas) => clientesDaCarga(entregas).flat();

export function mesmaParada(pedido, a, b) {
  return pedido.type === 'PCS' && Boolean(a && b) && chaveDe(a) !== null && chaveDe(a) === chaveDe(b);
}

export function paradasDaCarga(pedido) {
  const paradas = [];
  for (const entrega of pedido.deliveries ?? []) {
    const parada = paradas.find((notas) => mesmaParada(pedido, notas[0], entrega));
    if (parada) parada.push(entrega);
    else paradas.push([entrega]);
  }
  return paradas;
}

/** "2ª entrega", ou "2ª entrega, nota 1" quando a parada tem mais de uma nota. */
export function nomeDaEntrega(pedido, entrega) {
  const paradas = paradasDaCarga(pedido);
  const i = paradas.findIndex((notas) => notas.some((e) => e.seq === entrega.seq));
  // sem parada com várias notas, vale o número da própria entrega
  if (i < 0 || paradas.every((notas) => notas.length === 1)) return `${entrega.seq}ª entrega`;
  const n = paradas[i].findIndex((e) => e.seq === entrega.seq);
  return `${i + 1}ª entrega${paradas[i].length > 1 ? `, nota ${n + 1}` : ''}`;
}
