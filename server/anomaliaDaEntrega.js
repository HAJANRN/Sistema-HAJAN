/**
 * Anomalia salva numa entrega de Cargas vira anomalia de NF (uma por nota de venda da entrega).
 * Os arquivos ficam na entrega: a ficha da NF os lê de lá.
 */
import { invoiceKindOf, invoicesForDelivery } from '../src/types.ts';
import { registrarAnomaliaDaEntrega } from './anomalias.js';
import { REFUSAL_LABELS } from './reasons.js';

const MOTIVO_PARA_TIPO = {
  falta_peso: 'quebra_peso',
  falta_pecas: 'troca_falta_peca',
  falta_peso_peca: 'troca_falta_peca',
  falta_caixa: 'troca_falta_peca',
  troca_palete: 'troca_falta_peca',
  sobra_peso: 'sobra_peso',
  qualidade: 'qualidade',
  sem_vacuo: 'qualidade',
  produto_invertido: 'qualidade',
  camera_fria: 'qualidade',
};

/** Motivo de Cargas → tipo da anomalia de NF; sem equivalente vira "outro". */
export const tipoDoMotivo = (motivo) => MOTIVO_PARA_TIPO[motivo] ?? 'outro';

const observacaoDe = (pedido, entrega, quantas) =>
  [
    `Criada da entrega do pedido ${pedido.type} ${pedido.number} (${REFUSAL_LABELS[entrega.reason] ?? 'sem motivo'})`,
    quantas > 1 ? `Entrega com ${quantas} notas: cancele a que não se aplica.` : '',
    entrega.observation ? String(entrega.observation).trim() : '',
  ]
    .filter(Boolean)
    .join('\n');

/**
 * @param pedido pedido como vem de `getOrder`; @param entrega a entrega com `reason`.
 * @returns {{ criadas: object[], reaproveitadas: object[], motivos: string[] }}
 */
export function anomaliaDaEntrega(pedido, entrega, db) {
  const numeros = [...new Set(invoicesForDelivery(pedido, entrega).filter((n) => invoiceKindOf(n) === 'venda').map((n) => String(n.number)))];
  if (numeros.length === 0) return { criadas: [], reaproveitadas: [], motivos: ['entrega sem nota de venda'] };
  const feitas = registrarAnomaliaDaEntrega(
    {
      nfs: numeros,
      tipo: tipoDoMotivo(entrega.reason),
      pedidoId: pedido.id,
      entregaSeq: entrega.seq,
      observacao: observacaoDe(pedido, entrega, numeros.length),
    },
    db,
  );
  return {
    criadas: feitas.filter((f) => f.criada).map((f) => f.anomalia),
    reaproveitadas: feitas.filter((f) => f.anomalia && !f.criada).map((f) => f.anomalia),
    motivos: feitas.filter((f) => f.motivo).map((f) => f.motivo),
  };
}
