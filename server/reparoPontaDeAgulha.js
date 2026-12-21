/**
 * O 371842 ("P. Agulha Boi") e o 367630 ("P. Agulha Boi S/ Fralda") são produtos diferentes. Uma
 * troca antiga, feita ao ligar o servidor, apagou o 367630 do pedido e inativou o 371842 no
 * Cadastros. Este reparo devolve o 371842: se o pedido ainda o usa e nenhuma linha dele está ativa,
 * reativa a mais antiga e põe no pedido o nome do cadastro.
 */
const CODIGO = '371842';

/** Devolve se mudou alguma coisa. */
export function reativarAgulhaBoiInativada(db, agora = new Date().toISOString()) {
  const noPedido = db.prepare('SELECT 1 FROM emissor_produtos WHERE codigo = ?').get(CODIGO);
  if (!noPedido) return false;
  const linhas = db.prepare('SELECT id, descricao, ativo FROM cad_produtos WHERE codigo = ? ORDER BY id').all(CODIGO);
  if (!linhas.length || linhas.some((linha) => linha.ativo)) return false;
  db.prepare('UPDATE cad_produtos SET ativo = 1, atualizado_em = ? WHERE id = ?').run(agora, linhas[0].id);
  db.prepare('UPDATE emissor_produtos SET descricao = ? WHERE codigo = ?').run(linhas[0].descricao, CODIGO);
  return true;
}
