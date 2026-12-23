/** Pedido de carne com osso faturou: lembra quem manda o e-mail pedindo os dados do faturamento. */
import { faltaPedirDados } from '../../src/cargas/dadosFaturamento.ts';

export const QUEM_PEDE_OS_DADOS = 'eduarda.hajan';

export function avisarDadosFaturamento(pedidos, criarUmaVez) {
  for (const pedido of pedidos.filter(faltaPedirDados)) {
    // sem a revisão: a planilha revisada é o mesmo pedido
    criarUmaVez(`dados-faturamento|${pedido.number}|${pedido.route}`, {
      titulo: `PÇS ${pedido.number} ${pedido.route} faturado: enviar o e-mail dos dados do faturamento`,
      mensagem: [...new Set(pedido.deliveries.map((e) => e.name))].join('\n'),
      usuario: QUEM_PEDE_OS_DADOS,
      rota: 'cargas',
    });
  }
}
