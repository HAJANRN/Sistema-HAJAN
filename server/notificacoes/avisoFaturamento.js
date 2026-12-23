/**
 * Avisa quando um pedido ganha nota de venda. Não depende de por onde a nota chegou (planilha do
 * ERP ou XML do Drive): compara os pedidos faturados com os que já foram anotados.
 */
import { invoiceKindOf } from '../../src/types.ts';

const ROTULO_TIPO = { CXS: 'caixaria', CHQ: 'charque', SPG: 'SPG' };
const INICIO = '__inicio__';

const temVenda = (pedido) => {
  const notas = pedido.billing?.invoices?.length
    ? pedido.billing.invoices
    : (pedido.deliveries ?? []).flatMap((e) => e.notasDrive ?? []);
  return notas.some((n) => invoiceKindOf(n) === 'venda');
};

export function avisarFaturados(db, pedidos, criar) {
  // tudo ou nada: falhando no meio, a próxima passada refaz sem perder nem repetir aviso
  db.exec('BEGIN IMMEDIATE');
  try {
    anotarEAvisar(db, pedidos, criar);
    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}

function anotarEAvisar(db, pedidos, criar) {
  db.exec('CREATE TABLE IF NOT EXISTS faturamento_avisado (chave TEXT PRIMARY KEY, em TEXT NOT NULL)');
  const anotar = db.prepare('INSERT OR IGNORE INTO faturamento_avisado (chave, em) VALUES (?, ?)');
  const agora = new Date().toISOString();
  // na primeira passada só anota: não despeja um aviso para cada pedido antigo
  const primeira = anotar.run(INICIO, agora).changes > 0;
  for (const pedido of pedidos.filter(temVenda)) {
    // sem a revisão: a planilha revisada é o mesmo pedido
    if (anotar.run(`${pedido.type}-${pedido.number}-${pedido.route}`, agora).changes === 0 || primeira) continue;
    criar({
      titulo: `Pedido ${pedido.number} (${ROTULO_TIPO[pedido.type] ?? pedido.type}): faturado`,
      mensagem: [...new Set(pedido.deliveries.map((e) => e.name))].join('\n'),
      equipes: ['logistica', 'vendas'],
      rota: 'cargas',
    });
  }
}
