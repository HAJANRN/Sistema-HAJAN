const ORDEM_CATEGORIAS = ['CXS', 'PÇS', 'CHQ', 'SPG'];

const tabelaExiste = (db, nome) =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nome));

export function categoriaDoClone(payload, categoriasFallback = []) {
  const categoriasPayload = String(payload?.categoria ?? '')
    .split('-')
    .map((categoria) => categoria.trim().toUpperCase())
    .filter((categoria) => ORDEM_CATEGORIAS.includes(categoria));
  const entregas = Array.isArray(payload?.entregas) ? payload.entregas : [];
  const categoriasProdutos = entregas
    .flatMap((entrega) => (Array.isArray(entrega?.produtos) ? entrega.produtos : []))
    .map((produto) => String(produto.categoria ?? '').trim().toUpperCase())
    .filter((categoria) => ORDEM_CATEGORIAS.includes(categoria));
  const categorias = categoriasPayload.length
    ? categoriasPayload
    : categoriasProdutos.length
      ? categoriasProdutos
      : categoriasFallback;
  return ORDEM_CATEGORIAS.filter((categoria) => categorias.includes(categoria)).join('-') || 'PÇS';
}

export function nomeArquivoClone(numero, categoria) {
  return `${categoria}-${numero}.json`;
}

/** Migra clones antigos para uma chave primária que inclui a categoria. */
export function prepararClonesPorCategoria(db) {
  const nomeTabela = 'emissor_pedidos_clonagem';
  if (!tabelaExiste(db, nomeTabela)) {
    db.exec(`CREATE TABLE ${nomeTabela} (
      numero TEXT NOT NULL,
      categoria TEXT NOT NULL,
      criado_em TEXT,
      payload TEXT NOT NULL,
      PRIMARY KEY (numero, categoria)
    )`);
    return;
  }

  const colunas = db.prepare(`PRAGMA table_info(${nomeTabela})`).all();
  const chaves = colunas.filter((coluna) => coluna.pk > 0).sort((a, b) => a.pk - b.pk).map((coluna) => coluna.name);
  if (colunas.some((coluna) => coluna.name === 'categoria') && chaves.includes('numero') && chaves.includes('categoria')) {
    return;
  }

  const legado = `${nomeTabela}_legacy_numero`;
  if (tabelaExiste(db, legado)) throw new Error(`a tabela de migração ${legado} já existe`);

  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`ALTER TABLE ${nomeTabela} RENAME TO ${legado}`);
    db.exec(`CREATE TABLE ${nomeTabela} (
      numero TEXT NOT NULL,
      categoria TEXT NOT NULL,
      criado_em TEXT,
      payload TEXT NOT NULL,
      PRIMARY KEY (numero, categoria)
    )`);

    const categoriasPorNumero = new Map();
    if (tabelaExiste(db, 'emissor_pedidos_semana')) {
      for (const linha of db.prepare('SELECT numero, categoria FROM emissor_pedidos_semana').all()) {
        const numero = String(linha.numero);
        const categorias = categoriasPorNumero.get(numero) ?? [];
        categorias.push(linha.categoria);
        categoriasPorNumero.set(numero, categorias);
      }
    }

    const inserir = db.prepare(
      `INSERT OR IGNORE INTO ${nomeTabela} (numero, categoria, criado_em, payload) VALUES (?, ?, ?, ?)`,
    );
    for (const linha of db.prepare(`SELECT numero, criado_em, payload FROM ${legado}`).all()) {
      let payload = {};
      try {
        payload = JSON.parse(linha.payload);
      } catch {
        payload = {};
      }
      const categoria = categoriaDoClone(payload, categoriasPorNumero.get(String(linha.numero)) ?? []);
      inserir.run(
        String(linha.numero),
        categoria,
        linha.criado_em ?? null,
        JSON.stringify({ ...payload, numero: String(linha.numero), categoria }),
      );
    }
    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}
