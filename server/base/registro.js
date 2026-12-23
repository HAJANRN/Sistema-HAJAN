/**
 * Registro de atividade: quem fez o quê e quando, para a TI acompanhar. Grava alterações (tudo que
 * não é leitura), logins e acessos negados. Nunca guarda o corpo da requisição (senhas).
 */
const LEITURA = new Set(['GET', 'HEAD', 'OPTIONS']);
const DIAS_GUARDADOS = 180;
const LIMITE = 200;

export function prepararRegistro(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS registro_atividade (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quando TEXT NOT NULL,
      quem TEXT NOT NULL,
      papel TEXT NOT NULL,
      metodo TEXT NOT NULL,
      caminho TEXT NOT NULL,
      status INTEGER NOT NULL,
      ip TEXT,
      ms INTEGER
    );
    CREATE INDEX IF NOT EXISTS registro_atividade_quando ON registro_atividade (quando);
  `);
  return db;
}

export function deveRegistrar(metodo, caminho, status) {
  if (caminho === '/api/health') return false;
  return !LEITURA.has(String(metodo).toUpperCase()) || status === 401 || status === 403;
}

let gravacoes = 0;

export function gravarRegistro(db, { quem, papel, metodo, caminho, status, ip, ms }) {
  const { lastInsertRowid } = db
    .prepare(
      'INSERT INTO registro_atividade (quando, quem, papel, metodo, caminho, status, ip, ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      new Date().toISOString(),
      String(quem || '—').slice(0, 80),
      String(papel || 'operacao'),
      String(metodo).toUpperCase().slice(0, 10),
      String(caminho).slice(0, 300),
      Number(status) || 0,
      ip ? String(ip).slice(0, 60) : null,
      Number.isFinite(ms) ? Math.round(ms) : null,
    );
  // De tempos em tempos apaga o que passou do prazo, para o banco não crescer sem fim.
  if (++gravacoes % 500 === 0) {
    const limite = new Date(Date.now() - DIAS_GUARDADOS * 86_400_000).toISOString();
    db.prepare('DELETE FROM registro_atividade WHERE quando < ?').run(limite);
  }
  return { id: Number(lastInsertRowid) };
}

export function listarRegistro(db, { depois, antes, equipe, texto } = {}) {
  const filtros = [];
  const valores = [];
  if (Number(depois) > 0) {
    filtros.push('id > ?');
    valores.push(Number(depois));
  }
  if (Number(antes) > 0) {
    filtros.push('id < ?');
    valores.push(Number(antes));
  }
  if (equipe) {
    filtros.push('papel = ?');
    valores.push(String(equipe));
  }
  if (texto) {
    filtros.push('(LOWER(quem) LIKE ? OR LOWER(caminho) LIKE ? OR ip LIKE ?)');
    const like = `%${String(texto).toLowerCase().slice(0, 80)}%`;
    valores.push(like, like, like);
  }
  const onde = filtros.length ? `WHERE ${filtros.join(' AND ')}` : '';
  const itens = db
    .prepare(`SELECT * FROM registro_atividade ${onde} ORDER BY id DESC LIMIT ${LIMITE}`)
    .all(...valores)
    .map((r) => ({ ...r, id: Number(r.id), status: Number(r.status), ms: r.ms === null ? null : Number(r.ms) }));
  return { itens };
}
