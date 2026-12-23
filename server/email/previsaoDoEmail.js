import { cargasDoPedido } from '../cargas/cargaDoPedido.js';
import { clientesDaCarga } from '../cargas/paradas.js';

/** Padrão do carro de carne com osso: três clientes descarregados por dia, sem domingo. */
const PARADAS_POR_DIA = 3;

/** Data ISO do `dias`-ésimo dia de descarga contado de `inicio`. */
function diaDeDescarga(inicio, dias) {
  const data = new Date(`${inicio}T00:00:00Z`);
  for (let restam = dias; restam > 0; ) {
    data.setUTCDate(data.getUTCDate() + 1);
    if (data.getUTCDay() !== 0) restam -= 1;
  }
  return data.toISOString().slice(0, 10);
}

/** Data e peso previstos de cada parada do carro, para o e-mail do pedido, a partir da data de entrega dele. */
export function previsaoDoEmail(clone, cadastro) {
  const cargas = cargasDoPedido(clone, cadastro);
  if (!cargas.length || cargas[0].deliveryDate < cargas[0].shipDate) return [];
  // um pedido PÇS/CXS vira duas cargas do mesmo caminhão: junta as entregas pela ordem do pedido, somando o peso
  const porSeq = new Map();
  for (const d of cargas.flatMap((c) => c.deliveries)) {
    porSeq.set(d.seq, { ...d, weightKg: (porSeq.get(d.seq)?.weightKg ?? 0) + (d.weightKg ?? 0) });
  }
  return clientesDaCarga([...porSeq.values()]).map((notas, i) => ({
    cliente: notas[0].name,
    cidade: [notas[0].city, notas[0].uf].filter(Boolean).join('/'),
    data: diaDeDescarga(cargas[0].deliveryDate, Math.floor(i / PARADAS_POR_DIA)),
    kg: notas.reduce((soma, n) => soma + n.weightKg, 0) || null,
  }));
}
