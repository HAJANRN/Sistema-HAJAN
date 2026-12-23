import { ehEquipe, gereSistema } from '../usuarios/equipes.js';

/**
 * Central de notificações. As regras que criam avisos chamam `criarNotificacao`; cada pessoa vê
 * as da sua equipe (ou as sem equipe, para todos) e marca como lidas só para si.
 */
const LIMITE = 100;

export function prepararNotificacoes(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS notificacoes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      titulo TEXT NOT NULL,
      mensagem TEXT NOT NULL DEFAULT '',
      equipes TEXT NOT NULL DEFAULT '',
      rota TEXT,
      criada_em TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS notificacoes_lidas (
      notificacao_id INTEGER NOT NULL,
      leitor TEXT NOT NULL,
      lida_em TEXT NOT NULL,
      PRIMARY KEY (notificacao_id, leitor)
    );
    CREATE TABLE IF NOT EXISTS notificacoes_unicas (
      chave TEXT PRIMARY KEY,
      notificacao_id INTEGER NOT NULL
    );
  `);
  // aviso para uma pessoa só (login); bancos antigos ganham a coluna sem recriar a tabela
  if (!db.prepare('PRAGMA table_info(notificacoes)').all().some((c) => c.name === 'usuario')) {
    db.exec('ALTER TABLE notificacoes ADD COLUMN usuario TEXT');
  }
  return db;
}

/** `equipes` vazio = todas as equipes; `usuario` = só essa conta vê. `rota` = tela que o aviso abre. */
export function criarNotificacao(db, { titulo, mensagem = '', equipes = [], rota = null, usuario = null }) {
  const texto = String(titulo ?? '').trim();
  if (!texto) throw new Error('notificação sem título');
  const lista = (equipes ?? []).filter(ehEquipe);
  const { lastInsertRowid } = db
    .prepare('INSERT INTO notificacoes (titulo, mensagem, equipes, rota, usuario, criada_em) VALUES (?, ?, ?, ?, ?, ?)')
    .run(texto.slice(0, 160), String(mensagem ?? '').slice(0, 2000), lista.join(','), rota, usuario, new Date().toISOString());
  return { id: Number(lastInsertRowid) };
}

export function criarNotificacaoUmaVez(db, chave, dados) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const existente = db.prepare('SELECT notificacao_id FROM notificacoes_unicas WHERE chave = ?').get(chave);
    if (existente) {
      db.exec('COMMIT');
      return { id: Number(existente.notificacao_id) };
    }
    const notificacao = criarNotificacao(db, dados);
    db.prepare('INSERT INTO notificacoes_unicas (chave, notificacao_id) VALUES (?, ?)').run(chave, notificacao.id);
    db.exec('COMMIT');
    return notificacao;
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}

const visivel = (papel, equipes) => gereSistema(papel) || !equipes || equipes.split(',').includes(papel);

export function listarNotificacoes(db, { papel, leitor, usuario = null }) {
  const linhas = db
    .prepare(
      `SELECT n.*, l.lida_em FROM notificacoes n
       LEFT JOIN notificacoes_lidas l ON l.notificacao_id = n.id AND l.leitor = ?
       ORDER BY n.id DESC LIMIT ?`,
    )
    .all(leitor, LIMITE * 3)
    .filter((n) => (n.usuario ? n.usuario === usuario : visivel(papel, n.equipes)))
    .slice(0, LIMITE);
  const itens = linhas.map((n) => ({
    id: Number(n.id),
    titulo: n.titulo,
    mensagem: n.mensagem,
    rota: n.rota ?? null,
    criadaEm: n.criada_em,
    lida: Boolean(n.lida_em),
  }));
  return { itens, naoLidas: itens.filter((n) => !n.lida).length };
}

/** `ids` null = todas as visíveis para a equipe. */
export function marcarLidas(db, leitor, ids, papel, usuario = null) {
  const alvo = ids ?? listarNotificacoes(db, { papel, leitor, usuario }).itens.map((n) => n.id);
  const inserir = db.prepare('INSERT OR IGNORE INTO notificacoes_lidas (notificacao_id, leitor, lida_em) VALUES (?, ?, ?)');
  const agora = new Date().toISOString();
  for (const id of alvo) {
    if (Number.isInteger(Number(id))) inserir.run(Number(id), leitor, agora);
  }
}
