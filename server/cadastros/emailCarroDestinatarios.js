/**
 * Destinatários fixos do e-mail do carro de peças (Para e Cc). Ficam no banco, não no
 * código: o repositório é público e a lista muda sem precisar de nova versão.
 */

const CHAVE = 'email_carro';
const EMAIL = /^[^\s@;,]+@[^\s@;,]+\.[^\s@;,]+$/;
const MAX_ENDERECOS = 30;

export function prepararEmailCarro(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS emissor_config (
      chave TEXT PRIMARY KEY,
      valor TEXT NOT NULL,
      atualizado_em TEXT NOT NULL
    );
  `);
  return db;
}

/** Aceita lista ou texto separado por vírgula, ponto e vírgula ou quebra de linha. */
function normalizar(entrada) {
  const partes = Array.isArray(entrada) ? entrada : String(entrada ?? '').split(/[;,\n]+/);
  const vistos = new Set();
  const lista = [];
  for (const parte of partes) {
    const email = String(parte ?? '').trim();
    if (!email) continue;
    if (!EMAIL.test(email)) {
      throw Object.assign(new Error(`e-mail inválido: ${email}`), { status: 400 });
    }
    const chave = email.toLowerCase();
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    lista.push(email);
  }
  if (lista.length > MAX_ENDERECOS) {
    throw Object.assign(new Error(`no máximo ${MAX_ENDERECOS} endereços`), { status: 400 });
  }
  return lista;
}

export function lerDestinatarios(db) {
  const linha = db.prepare('SELECT valor FROM emissor_config WHERE chave = ?').get(CHAVE);
  if (!linha) return { para: [], cc: [] };
  try {
    const salvo = JSON.parse(linha.valor);
    return {
      para: Array.isArray(salvo.para) ? salvo.para : [],
      cc: Array.isArray(salvo.cc) ? salvo.cc : [],
    };
  } catch {
    return { para: [], cc: [] };
  }
}

export function salvarDestinatarios(db, entrada) {
  const valor = { para: normalizar(entrada?.para), cc: normalizar(entrada?.cc) };
  db.prepare(
    'INSERT OR REPLACE INTO emissor_config (chave, valor, atualizado_em) VALUES (?, ?, ?)',
  ).run(CHAVE, JSON.stringify(valor), new Date().toISOString());
  return valor;
}
