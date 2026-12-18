/**
 * A JBS trocou o código da ponta de agulha sem fralda (367630 → 371842). Decidido pela
 * Administração em 2026-12-18: o 371842 passa a ser só o "S/ Fralda". Os pedidos já gerados
 * não mudam. Pode rodar sempre: depois da primeira vez o código antigo não existe mais.
 */
const ANTIGO = '367630';
const NOVO = '371842';
const NOME = 'P. Agulha Boi S/ Fralda';

/** Devolve se mudou alguma coisa. */
export function aplicarCodigoNovoDaPontaDeAgulha(db, agora = new Date().toISOString()) {
  const tem = (codigo) => Boolean(db.prepare('SELECT 1 FROM emissor_produtos WHERE codigo = ?').get(codigo));
  if (!tem(ANTIGO) || !tem(NOVO)) return false;
  db.prepare('UPDATE emissor_produtos SET descricao = ? WHERE codigo = ?').run(NOME, NOVO);
  db.prepare('DELETE FROM emissor_produtos WHERE codigo = ?').run(ANTIGO);
  db.prepare('UPDATE cad_produtos SET ativo = 0, atualizado_em = ? WHERE codigo = ? AND descricao <> ?').run(agora, NOVO, NOME);
  return true;
}
