/**
 * Anomalia salva numa entrega de Cargas vira anomalia de NF (uma por nota de venda da entrega).
 * Os arquivos ficam na entrega: a ficha da NF os lê de lá.
 */
import { nomeDaEntrega, paradasDaCarga } from './paradas.js';
import { invoiceKindOf, invoicesForDelivery } from '../src/types.ts';
import { atualizarAnomalia, registrarAnomaliaDaEntrega } from './anomalias.js';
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
    `Cliente: ${[entrega.name, [entrega.city, entrega.uf].filter(Boolean).join('/')].filter(Boolean).join(' · ')}`,
    entrega.observation ? String(entrega.observation).trim() : '',
  ]
    .filter(Boolean)
    .join('\n');

/** Itens da anomalia: os produtos da entrega que a nota traz (peso da nota); sem itens na nota, todos os da entrega. */
function itensDaEntrega(entrega, nota) {
  const produtos = entrega.products ?? [];
  const pesoDaNota = new Map((nota.items ?? []).map((i) => [String(i.code).trim(), i.kg]));
  const daNota = pesoDaNota.size ? produtos.filter((p) => pesoDaNota.has(String(p.code).trim())) : [];
  return (daNota.length ? daNota : produtos).map((p) => ({
    produto: [p.code, p.name].filter(Boolean).join(' '),
    faturado_kg: pesoDaNota.get(String(p.code).trim()) ?? p.kg ?? null,
    quebra_kg: null,
    preco: null,
  }));
}

const pedidoComoAEquipeEscreve = ({ type, number, route }) => {
  if (!/^[A-Z]{3}$/.test(route ?? '')) return `${type} ${number}`;
  return ['CXS', 'PÇS'].includes(type) ? `${number} ${route}` : `${type} ${number} ${route}`;
};

const motivoDe = (entrega) => (entrega.reason === 'outro' && String(entrega.note ?? '').trim()) || (REFUSAL_LABELS[entrega.reason] ?? '');

/**
 * @param pedido pedido como vem de `getOrder`; @param entrega a entrega com `reason`.
 * @returns {{ criadas: object[], reaproveitadas: object[], motivos: string[] }}
 */
export function anomaliaDaEntrega(pedido, entrega, db) {
  const notasDeVenda = invoicesForDelivery(pedido, entrega).filter((n) => invoiceKindOf(n) === 'venda');
  const numeros = [...new Set(notasDeVenda.map((n) => String(n.number)))];
  if (numeros.length === 0) return { criadas: [], reaproveitadas: [], motivos: ['entrega sem nota de venda'] };
  const feitas = registrarAnomaliaDaEntrega(
    {
      nfs: numeros,
      tipo: tipoDoMotivo(entrega.reason),
      pedidoId: pedido.id,
      entregaSeq: entrega.seq,
      observacao: observacaoDe(pedido, entrega, numeros.length),
      camposPorNf: (numero) => ({
        entrega_desc: `${nomeDaEntrega(pedido, entrega)}: NF ${numero} (${[entrega.name, [entrega.city, entrega.uf].filter(Boolean).join('/')].filter(Boolean).join(', ')})`,
        ocorrido: String(entrega.observation ?? '').trim(),
        motivo_devolucao: motivoDe(entrega),
        carga: `${paradasDaCarga(pedido).length} ${paradasDaCarga(pedido).length === 1 ? 'entrega' : 'entregas'}`,
        rota: pedido.route,
        // como a equipe escreve: "2577 TCM"; sem praça conhecida, o tipo e o número
        // caixaria e carne com osso saem só com o número; os demais (CHQ, SPG...) levam o tipo junto
        pedido: pedidoComoAEquipeEscreve(pedido),
        placa: pedido.billing?.plates?.[0] ?? pedido.plates,
        transportadora: pedido.instrucaoTransporte?.transportadora,
        motorista: pedido.instrucaoTransporte?.motorista,
        itens_ce: itensDaEntrega(entrega, notasDeVenda.find((n) => Number(n.number) === Number(numero)) ?? {}),
      }),
    },
    db,
  );
  // motivo corrigido no card: em Aviso, troca o texto automático antigo; o que a equipe digitou fica
  for (const feito of feitas) {
    const atual = feito.anomalia;
    const novo = motivoDe(entrega);
    if (atual?.etapa === 'aviso' && novo && atual.motivo_devolucao !== novo && Object.values(REFUSAL_LABELS).includes(atual.motivo_devolucao)) {
      feito.anomalia = atualizarAnomalia(atual.id, { motivo_devolucao: novo }, db);
    }
  }
  return {
    criadas: feitas.filter((f) => f.criada).map((f) => f.anomalia),
    reaproveitadas: feitas.filter((f) => f.anomalia && !f.criada).map((f) => f.anomalia),
    motivos: feitas.filter((f) => f.motivo).map((f) => f.motivo),
  };
}
