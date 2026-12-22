import { cargasDoPedido } from './cargaDoPedido.js';
import { estimateDeliveries } from './estimates.js';
import { clientesDaCarga } from './paradas.js';

/**
 * Data prevista de cada parada do carro, para o e-mail do pedido: a primeira na data de entrega do pedido e as
 * seguintes pela distância, a mesma conta da previsão que Cargas mostra.
 */
export function previsaoDoEmail(clone, cadastro, ajustes) {
  const cargas = cargasDoPedido(clone, cadastro);
  if (!cargas.length || cargas[0].deliveryDate < cargas[0].shipDate) return [];
  // um pedido PÇS/CXS vira duas cargas do mesmo caminhão: junta as entregas pela ordem do pedido
  const porSeq = new Map(cargas.flatMap((c) => c.deliveries).map((d) => [d.seq, d]));
  const deliveries = [...porSeq.values()].sort((a, b) => a.seq - b.seq);
  const { route, deliveryDate } = cargas[0];
  const previstas = estimateDeliveries({ route, deliveryDate, deliveries }, ajustes);
  const datas = new Map(previstas.map((p) => [p.seq, p.eta?.slice(0, 10) ?? null]));
  return clientesDaCarga(deliveries).map(([d]) => ({
    cliente: d.name,
    cidade: [d.city, d.uf].filter(Boolean).join('/'),
    data: datas.get(d.seq) ?? null,
  }));
}
