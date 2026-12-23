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
    CREATE TABLE IF NOT EXISTS preco_semana (
      codigo TEXT PRIMARY KEY,
      comercial REAL NOT NULL,
      regua REAL,
      vigencia TEXT NOT NULL,
      valida_ate TEXT,
      recebido_em TEXT NOT NULL
    );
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

/** Tabela de preços da semana (código → preço comercial e régua): guarda só a mais recente. */
export function salvarPrecos(db, { vigencia, validaAte, itens }, recebidoEm) {
  const inserir = db.prepare(
    'INSERT INTO preco_semana (codigo, comercial, regua, vigencia, valida_ate, recebido_em) VALUES (?, ?, ?, ?, ?, ?)',
  );
  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM preco_semana');
    for (const i of itens) inserir.run(i.codigo, i.comercial, i.regua, vigencia, validaAte, recebidoEm);
    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}

export function precosAtuais(db) {
  const linhas = db.prepare('SELECT * FROM preco_semana').all();
  if (!linhas.length) return null;
  return {
    vigencia: linhas[0].vigencia,
    validaAte: linhas[0].valida_ate,
    recebidoEm: linhas[0].recebido_em,
    porCodigo: Object.fromEntries(linhas.map((l) => [l.codigo, { comercial: l.comercial, regua: l.regua }])),
  };
}

/**
 * Produtos que têm estoque (disponibilidade > 0) na data e no tipo escolhidos, cada um com as
 * unidades que o têm (com a quantidade de cada uma) e o preço da tabela da semana (pelo código; null se o código não está nela).
 */
export function produtosDisponiveis(db, filtros = {}) {
  const planilha = db.prepare('SELECT MAX(planilha) AS planilha FROM estoque_linhas').get().planilha;
  if (!planilha) return null;
  const data = escolher(filtros.data, distintos(db, 'data', planilha), planilha);
  const temperatura = escolher(filtros.temperatura, distintos(db, 'temperatura', planilha), TEMPERATURA_PADRAO);
  const linhas = db
    .prepare(
      `SELECT codigo, descricao, unidade, disponibilidade FROM estoque_linhas
       WHERE planilha = ? AND data = ? AND temperatura = ? AND disponibilidade > 0
       ORDER BY descricao, codigo, unidade`,
    )
    .all(planilha, data, temperatura);
  const precos = precosAtuais(db);
  const porCodigo = new Map();
  for (const l of linhas) {
    if (!porCodigo.has(l.codigo)) {
      const preco = precos?.porCodigo[l.codigo];
      porCodigo.set(l.codigo, {
        codigo: l.codigo,
        descricao: l.descricao,
        unidades: [],
        quantidades: {},
        preco: preco?.comercial ?? null,
        regua: preco?.regua ?? null,
      });
    }
    const produto = porCodigo.get(l.codigo);
    produto.unidades.push(l.unidade);
    produto.quantidades[l.unidade] = l.disponibilidade;
  }
  return {
    planilha,
    data,
    temperatura,
    datas: distintos(db, 'data', planilha),
    temperaturas: distintos(db, 'temperatura', planilha),
    unidades: [...new Set(linhas.map((l) => l.unidade))].sort(),
    vigencia: precos?.vigencia ?? null,
    validaAte: precos?.validaAte ?? null,
    produtos: [...porCodigo.values()],
  };
}

/** Todas as linhas da planilha mais recente (para montar as sugestões de carga). */
export function linhasDaPlanilha(db) {
  const planilha = db.prepare('SELECT MAX(planilha) AS planilha FROM estoque_linhas').get().planilha;
  if (!planilha) return null;
  const linhas = db
    .prepare('SELECT data, unidade, temperatura, codigo, disponibilidade FROM estoque_linhas WHERE planilha = ?')
    .all(planilha);
  const recebidoEm = db.prepare('SELECT recebido_em AS r FROM estoque_linhas WHERE planilha = ? LIMIT 1').get(planilha).r;
  return { planilha, recebidoEm, linhas };
}
