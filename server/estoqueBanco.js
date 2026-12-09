/**
 * Estoque disponível (planilha "Disponibilidade Congelado"): guarda as planilhas dos últimos 7 dias
 * e devolve a mais recente. Só consulta: nada aqui mexe em venda ou pedido.
 */
const DIAS_GUARDADOS = 7;

export function prepararEstoque(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS estoque_disponivel (
      data TEXT NOT NULL,
      unidade TEXT NOT NULL,
      codigo TEXT NOT NULL,
      descricao TEXT NOT NULL,
      disponibilidade REAL NOT NULL,
      estoque_pronto REAL NOT NULL,
      carteira_alocada REAL NOT NULL,
      reprocesso REAL NOT NULL,
      producao_prevista REAL NOT NULL,
      recebido_em TEXT NOT NULL,
      ordem INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_estoque_disponivel_data ON estoque_disponivel (data);
  `);
  return db;
}

/** @returns {{ salvo: boolean, motivo?: 'mais-antiga' }} */
export function salvarEstoque(db, planilha, recebidoEm) {
  const maisRecente = db.prepare('SELECT MAX(data) AS data FROM estoque_disponivel').get().data;
  if (maisRecente && planilha.data < maisRecente) return { salvo: false, motivo: 'mais-antiga' };

  const inserir = db.prepare(
    `INSERT INTO estoque_disponivel (data, unidade, codigo, descricao, disponibilidade, estoque_pronto,
       carteira_alocada, reprocesso, producao_prevista, recebido_em, ordem)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM estoque_disponivel WHERE data = ?').run(planilha.data);
    planilha.itens.forEach((i, ordem) =>
      inserir.run(planilha.data, planilha.unidade, i.codigo, i.descricao, i.disponibilidade, i.estoquePronto,
        i.carteiraAlocada, i.reprocesso, i.producaoPrevista, recebidoEm, ordem),
    );
    db.prepare("DELETE FROM estoque_disponivel WHERE data < date(?, ?)").run(
      planilha.data > (maisRecente ?? '') ? planilha.data : maisRecente,
      `-${DIAS_GUARDADOS} days`,
    );
    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
  return { salvo: true };
}

export function estoqueAtual(db) {
  const linhas = db
    .prepare(
      `SELECT * FROM estoque_disponivel
       WHERE data = (SELECT MAX(data) FROM estoque_disponivel) ORDER BY ordem`,
    )
    .all();
  if (!linhas.length) return null;
  return {
    data: linhas[0].data,
    unidade: linhas[0].unidade,
    recebidoEm: linhas[0].recebido_em,
    itens: linhas.map((l) => ({
      codigo: l.codigo,
      descricao: l.descricao,
      disponibilidade: l.disponibilidade,
      estoquePronto: l.estoque_pronto,
      carteiraAlocada: l.carteira_alocada,
      reprocesso: l.reprocesso,
      producaoPrevista: l.producao_prevista,
    })),
  };
}
