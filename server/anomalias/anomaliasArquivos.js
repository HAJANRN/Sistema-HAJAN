/** Arquivos anexados na própria anomalia: ficam na pasta de dados do servidor. */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { safeFileName } from '../base/attachments.js';
import { ANEXO_MAX_BYTES, DATA_DIR } from '../config.js';

const PASTA = path.join(DATA_DIR, 'anomalias-arquivos');
/** Só o que a equipe usa; o tipo vem daqui, nunca do navegador (nada que rode script). */
const TIPOS = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain',
  xml: 'application/xml',
  msg: 'application/vnd.ms-outlook',
  eml: 'message/rfc822',
  zip: 'application/zip',
};

const erro = (mensagem, status = 400) => Object.assign(new Error(mensagem), { status });
const prontas = new WeakSet();
function tabela(db) {
  if (prontas.has(db)) return db;
  db.exec(`CREATE TABLE IF NOT EXISTS anomalias_arquivos (
    id TEXT PRIMARY KEY, anomalia_id INTEGER NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL,
    bytes INTEGER NOT NULL, arquivo TEXT NOT NULL, criado_em TEXT NOT NULL)`);
  prontas.add(db);
  return db;
}

export const listarArquivos = (anomaliaId, db) =>
  tabela(db)
    .prepare('SELECT id, name, mime, bytes, criado_em AS createdAt FROM anomalias_arquivos WHERE anomalia_id = ? ORDER BY criado_em, rowid')
    .all(anomaliaId);

export function guardarArquivo(anomaliaId, nome, buffer, db) {
  const name = safeFileName(nome);
  if (!name) throw erro('nome de arquivo inválido');
  const mime = TIPOS[path.extname(name).slice(1).toLowerCase()];
  if (!mime) throw erro('tipo de arquivo não aceito: use PDF, foto, planilha, documento ou e-mail');
  if (!buffer?.length) throw erro('arquivo vazio');
  if (buffer.length > ANEXO_MAX_BYTES) throw erro(`arquivo maior que ${Math.round(ANEXO_MAX_BYTES / 1_048_576)} MB`, 413);
  const id = randomUUID();
  fs.mkdirSync(PASTA, { recursive: true });
  fs.writeFileSync(path.join(PASTA, id), buffer);
  tabela(db)
    .prepare('INSERT INTO anomalias_arquivos (id, anomalia_id, name, mime, bytes, arquivo, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, anomaliaId, name, mime, buffer.length, id, new Date().toISOString());
  return { id, name, mime, bytes: buffer.length };
}

/** O arquivo de uma anomalia, com o caminho no disco; de outra anomalia não vale. */
export function acharArquivo(anomaliaId, id, db) {
  const linha = tabela(db).prepare('SELECT * FROM anomalias_arquivos WHERE id = ? AND anomalia_id = ?').get(String(id), anomaliaId);
  if (!linha) throw erro('arquivo não encontrado', 404);
  return { ...linha, caminho: path.join(PASTA, linha.arquivo) };
}

export function excluirArquivo(anomaliaId, id, db) {
  const achado = acharArquivo(anomaliaId, id, db);
  db.prepare('DELETE FROM anomalias_arquivos WHERE id = ?').run(achado.id);
  fs.rmSync(achado.caminho, { force: true });
}
