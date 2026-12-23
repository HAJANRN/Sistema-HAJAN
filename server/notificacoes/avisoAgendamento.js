import { exigeAgendamento } from '../../src/cargas/agendamento.ts';

const FINAIS = ['entregue', 'recusado'];
const ROTULO_TIPO = { CXS: 'caixaria', CHQ: 'charque', SPG: 'SPG' };
const LIMITE_TITULO = 160;

/** "A e B" até dois nomes; com mais, "A, B +N". */
export function tituloDoAviso(pedido, nomes) {
  const lista = nomes.length <= 2 ? nomes.join(' e ') : `${nomes.slice(0, 2).join(', ')} +${nomes.length - 2}`;
  const titulo = `Pedido ${pedido.number} (${ROTULO_TIPO[pedido.type] ?? pedido.type}): agendar ${lista}`;
  return titulo.length <= LIMITE_TITULO ? titulo : `${titulo.slice(0, LIMITE_TITULO - 1)}…`;
}

/**
 * Pedido novo com clientes que exigem agendamento: avisa a Logística, uma vez por pedido.
 * Pedido antigo ou já resolvido não avisa. Nunca lança: a importação não pode parar por causa do aviso.
 */
export function avisarAgendamento(pedido, { hoje, criar }) {
  try {
    if (!pedido.deliveryDate || pedido.deliveryDate < hoje) return false;
    const nomes = (pedido.deliveries ?? [])
      .filter((e) => exigeAgendamento(pedido.type, e.name) && !e.scheduledAt && !FINAIS.includes(e.status))
      .map((e) => e.name);
    if (nomes.length === 0) return false;
    criar({ titulo: tituloDoAviso(pedido, nomes), mensagem: nomes.join('\n'), equipes: ['logistica'], rota: 'cargas' });
    return true;
  } catch (erro) {
    console.error('aviso de agendamento:', erro);
    return false;
  }
}
