/**
 * Estoque disponível (planilha "Disponibilidade Congelado"): guarda as linhas de cada planilha
 * (data × unidade × temperatura × produto) e devolve a mais recente com os filtros pedidos.
 * Só consulta: nada aqui mexe em venda ou pedido. Guarda as planilhas dos últimos 7 dias.
 */
const DIAS_GUARDADOS = 7;
const UNIDADE_PADRAO = 'AFT';
const TEMPERATURA_PADRAO = 'CONGELADO';

export function prepararEstoque(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS estoque_linhas (
      planilha TEXT NOT NULL,
      data TEXT NOT NULL,
      unidade TEXT NOT NULL,
      temperatura TEXT NOT NULL,
      codigo TEXT NOT NULL,
      descricao TEXT NOT NULL,
      disponibilidade REAL NOT NULL,
      estoque_pronto REAL NOT NULL,
      estoque_chao REAL NOT NULL,
      recebido_em TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_estoque_linhas_planilha ON estoque_linhas (planilha, unidade, temperatura, data);
  `);
  return db;
}

/** @returns {{ salvo: boolean, motivo?: 'mais-antiga' }} */
export function salvarEstoque(db, { data: planilha, linhas }, recebidoEm) {
  const maisRecente = db.prepare('SELECT MAX(planilha) AS planilha FROM estoque_linhas').get().planilha;
  if (maisRecente && planilha < maisRecente) return { salvo: false, motivo: 'mais-antiga' };

  const inserir = db.prepare(
    `INSERT INTO estoque_linhas (planilha, data, unidade, temperatura, codigo, descricao, disponibilidade,
       estoque_pronto, estoque_chao, recebido_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM estoque_linhas WHERE planilha = ?').run(planilha);
    for (const l of linhas) {
      inserir.run(planilha, l.data, l.unidade, l.temperatura, l.codigo, l.descricao, l.disponibilidade, l.estoquePronto, l.estoqueChao, recebidoEm);
    }
    db.prepare('DELETE FROM estoque_linhas WHERE planilha < date(?, ?)').run(
      planilha > (maisRecente ?? '') ? planilha : maisRecente,
      `-${DIAS_GUARDADOS} days`,
    );
    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
  return { salvo: true };
}

const distintos = (db, coluna, planilha) =>
  db.prepare(`SELECT DISTINCT ${coluna} AS v FROM estoque_linhas WHERE planilha = ? ORDER BY ${coluna}`).all(planilha).map((r) => r.v);

/** Valor pedido se existir nas opções; senão o preferido; senão o primeiro. */
const escolher = (pedido, opcoes, preferido) =>
  opcoes.includes(pedido) ? pedido : opcoes.includes(preferido) ? preferido : opcoes[0];

/** Planilha mais recente com os filtros (data, unidade, temperatura); valores inválidos viram o padrão. */
export function estoqueAtual(db, filtros = {}) {
  const planilha = db.prepare('SELECT MAX(planilha) AS planilha FROM estoque_linhas').get().planilha;
  if (!planilha) return null;
  const datas = distintos(db, 'data', planilha);
  const unidades = distintos(db, 'unidade', planilha);
  const temperaturas = distintos(db, 'temperatura', planilha);
  const selecionado = {
    data: escolher(filtros.data, datas, planilha),
    unidade: escolher(filtros.unidade, unidades, UNIDADE_PADRAO),
    temperatura: escolher(filtros.temperatura, temperaturas, TEMPERATURA_PADRAO),
  };
  const linhas = db
    .prepare(
      `SELECT * FROM estoque_linhas WHERE planilha = ? AND data = ? AND unidade = ? AND temperatura = ?
       ORDER BY descricao`,
    )
    .all(planilha, selecionado.data, selecionado.unidade, selecionado.temperatura);
  return {
    planilha,
    recebidoEm: db.prepare('SELECT recebido_em AS r FROM estoque_linhas WHERE planilha = ? LIMIT 1').get(planilha).r,
    datas,
    unidades,
    temperaturas,
    selecionado,
    itens: linhas.map((l) => ({
      codigo: l.codigo,
      descricao: l.descricao,
      disponibilidade: l.disponibilidade,
      estoquePronto: l.estoque_pronto,
      estoqueChao: l.estoque_chao,
    })),
  };
}
