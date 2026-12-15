import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { ehEquipe } from './equipes.js';
import { problemaDaSenha } from './politicaSenha.js';

/**
 * Contas das equipes, guardadas no banco do sistema (só o hash da senha). O login mestre
 * (FRIBOI_USUARIO + senha do escritório) continua fora daqui e entra como Administração.
 */
const USUARIO_VALIDO = /^[a-z0-9._-]{3,40}$/;
const VALIDADE_SENHA_MS = 90 * 24 * 60 * 60 * 1000;

const erro400 = (mensagem) => Object.assign(new Error(mensagem), { status: 400 });

export function prepararUsuarios(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS usuarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario TEXT NOT NULL UNIQUE,
      nome TEXT NOT NULL,
      papel TEXT NOT NULL,
      senha_hash TEXT NOT NULL,
      ativo INTEGER NOT NULL DEFAULT 1,
      sessao INTEGER NOT NULL DEFAULT 1,
      criado_em TEXT NOT NULL,
      atualizado_em TEXT NOT NULL,
      senha_alterada_em TEXT
    );
    CREATE TABLE IF NOT EXISTS controle_senha_mestre (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      alterada_em TEXT
    );
    INSERT OR IGNORE INTO controle_senha_mestre (id, alterada_em) VALUES (1, NULL);
  `);
  const colunas = db.prepare('PRAGMA table_info(usuarios)').all();
  if (!colunas.some((coluna) => coluna.name === 'senha_alterada_em')) {
    db.exec('ALTER TABLE usuarios ADD COLUMN senha_alterada_em TEXT');
  }
  return db;
}

export function senhaExpirada(db, id, agora = Date.now()) {
  const alteradaEm =
    id === null
      ? db.prepare('SELECT alterada_em FROM controle_senha_mestre WHERE id = 1').get()?.alterada_em
      : porId(db, id)?.senha_alterada_em;
  if (typeof alteradaEm !== 'string') return true;
  const alterada = Date.parse(alteradaEm);
  return !Number.isFinite(alterada) || alterada > agora || agora - alterada >= VALIDADE_SENHA_MS;
}

export function marcarSenhaAtualizada(db, id, alteradaEm = new Date().toISOString()) {
  if (id === null) {
    db.prepare('UPDATE controle_senha_mestre SET alterada_em = ? WHERE id = 1').run(alteradaEm);
    return;
  }
  db.prepare('UPDATE usuarios SET senha_alterada_em = ? WHERE id = ?').run(alteradaEm, Number(id));
}

function hashSenha(senha, usuario) {
  const texto = String(senha ?? '');
  const problema = problemaDaSenha(texto, usuario);
  if (problema) throw erro400(problema);
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${scryptSync(texto, salt, 64).toString('hex')}`;
}

function senhaConfere(senha, guardado) {
  const [, salt, hash] = String(guardado).split('$');
  if (!salt || !hash) return false;
  const calculado = scryptSync(String(senha ?? ''), Buffer.from(salt, 'hex'), 64);
  const esperado = Buffer.from(hash, 'hex');
  return calculado.length === esperado.length && timingSafeEqual(calculado, esperado);
}

const publico = ({ id, usuario, nome, papel, ativo, criado_em, atualizado_em }) => ({
  id: Number(id),
  usuario,
  nome,
  papel,
  ativo: Boolean(ativo),
  criadoEm: criado_em,
  atualizadoEm: atualizado_em,
});

const normalizarUsuario = (valor) => String(valor ?? '').trim().toLowerCase();

function conferirPapel(papel) {
  if (!ehEquipe(papel)) throw erro400('escolha uma equipe válida');
  return papel;
}

function conferirNome(nome) {
  const texto = String(nome ?? '').trim();
  if (!texto || texto.length > 80) throw erro400('informe o nome (até 80 caracteres)');
  return texto;
}

const porId = (db, id) => db.prepare('SELECT * FROM usuarios WHERE id = ?').get(Number(id));

export const listarUsuarios = (db) =>
  db.prepare('SELECT * FROM usuarios ORDER BY ativo DESC, nome COLLATE NOCASE').all().map(publico);

/** `reservado`: nome do login mestre, que não pode ser reaproveitado. */
export function criarUsuario(db, dados, { reservado } = {}) {
  const usuario = normalizarUsuario(dados?.usuario);
  if (!USUARIO_VALIDO.test(usuario)) {
    throw erro400('usuário com 3 a 40 letras minúsculas, números, ponto, hífen ou sublinhado');
  }
  const repetido =
    (reservado && usuario === normalizarUsuario(reservado)) ||
    db.prepare('SELECT 1 FROM usuarios WHERE usuario = ?').get(usuario);
  if (repetido) throw erro400('esse usuário já existe');
  const nome = conferirNome(dados?.nome);
  const papel = conferirPapel(dados?.papel);
  const agora = new Date().toISOString();
  const { lastInsertRowid } = db
    .prepare(
      'INSERT INTO usuarios (usuario, nome, papel, senha_hash, ativo, criado_em, atualizado_em) VALUES (?, ?, ?, ?, 1, ?, ?)',
    )
    .run(usuario, nome, papel, hashSenha(dados?.senha, usuario), agora, agora);
  return publico(porId(db, lastInsertRowid));
}

/** `quem`: id de quem está editando; ninguém troca a própria equipe nem se desativa. */
export function atualizarUsuario(db, id, dados, quem = null) {
  const atual = porId(db, id);
  if (!atual) throw Object.assign(new Error('usuário não encontrado'), { status: 404 });
  const proprio = quem !== null && Number(quem) === Number(atual.id);
  const mudaPapel = dados?.papel !== undefined && dados.papel !== atual.papel;
  const desativa = dados?.ativo === false && Boolean(atual.ativo);
  if (proprio && (mudaPapel || desativa)) {
    throw erro400('não dá para mudar a própria equipe nem desativar a própria conta');
  }
  const nome = dados?.nome !== undefined ? conferirNome(dados.nome) : atual.nome;
  const papel = dados?.papel !== undefined ? conferirPapel(dados.papel) : atual.papel;
  const ativo = dados?.ativo !== undefined ? (dados.ativo ? 1 : 0) : atual.ativo;
  const senhaHash = dados?.senha ? hashSenha(dados.senha, atual.usuario) : atual.senha_hash;
  const senhaAlteradaEm = dados?.senha ? null : atual.senha_alterada_em;
  // Senha nova derruba as sessões abertas com a antiga.
  const sessao = Number(atual.sessao) + (dados?.senha ? 1 : 0);
  db.prepare(
    'UPDATE usuarios SET nome = ?, papel = ?, ativo = ?, senha_hash = ?, sessao = ?, atualizado_em = ?, senha_alterada_em = ? WHERE id = ?',
  ).run(nome, papel, ativo, senhaHash, sessao, new Date().toISOString(), senhaAlteradaEm, atual.id);
  return publico(porId(db, atual.id));
}

export function autenticarUsuario(db, usuario, senha) {
  const linha = db.prepare('SELECT * FROM usuarios WHERE usuario = ?').get(normalizarUsuario(usuario));
  if (!linha || !linha.ativo || !ehEquipe(linha.papel)) return null;
  return senhaConfere(senha, linha.senha_hash)
    ? { id: Number(linha.id), papel: linha.papel, sessao: Number(linha.sessao) }
    : null;
}

/** Conferido a cada requisição: conta desativada ou trocada de equipe vale na hora; a versão da senha só se `sessao` vier. */
export function buscarAtivo(db, id, sessao = null) {
  const linha = porId(db, id);
  if (!linha || !linha.ativo || !ehEquipe(linha.papel)) return null;
  if (sessao !== null && Number(sessao) !== Number(linha.sessao)) return null;
  return { id: Number(linha.id), papel: linha.papel };
}

/** A própria pessoa troca a senha: confere a atual, grava a nova e derruba as outras sessões. */
export function trocarPropriaSenha(db, id, atual, nova) {
  const linha = porId(db, id);
  if (!linha || !linha.ativo) throw Object.assign(new Error('conta não encontrada'), { status: 404 });
  if (!senhaConfere(atual, linha.senha_hash)) throw erro400('senha atual incorreta');
  atualizarUsuario(db, id, { senha: nova });
  marcarSenhaAtualizada(db, id);
  return { id: Number(linha.id), papel: linha.papel, sessao: Number(linha.sessao) + 1 };
}

/** Nome de login da conta, para o registro de atividade. */
export function usuarioDeId(db, id) {
  return db.prepare('SELECT usuario FROM usuarios WHERE id = ?').get(Number(id))?.usuario ?? null;
}
