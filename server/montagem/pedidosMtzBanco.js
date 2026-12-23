/**
 * Pedidos do PDF "PEDIDOS HAJAN": guarda só o mais novo (pela data de impressão), já lido. O PDF
 * em si não é guardado.
 */
export function prepararPedidosMtz(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pedidos_mtz (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      impresso_em TEXT NOT NULL,
      recebido_em TEXT NOT NULL,
      pedidos TEXT NOT NULL
    );
  `);
  return db;
}

/** @returns {{ salvo: boolean, motivo?: 'mais-antigo' }} */
export function salvarPedidosMtz(db, { impressoEm, pedidos }, recebidoEm) {
  const atual = db.prepare('SELECT impresso_em AS i FROM pedidos_mtz WHERE id = 1').get();
  if (atual && impressoEm < atual.i) return { salvo: false, motivo: 'mais-antigo' };
  db.prepare('INSERT OR REPLACE INTO pedidos_mtz (id, impresso_em, recebido_em, pedidos) VALUES (1, ?, ?, ?)').run(
    impressoEm,
    recebidoEm,
    JSON.stringify(pedidos),
  );
  return { salvo: true };
}

export function pedidosMtzAtuais(db) {
  const linha = db.prepare('SELECT * FROM pedidos_mtz WHERE id = 1').get();
  if (!linha) return null;
  return { impressoEm: linha.impresso_em, recebidoEm: linha.recebido_em, pedidos: JSON.parse(linha.pedidos) };
}
