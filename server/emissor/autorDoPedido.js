/**
 * Quem gerou cada pedido por último. TI e Administração substituem qualquer pedido; as outras
 * equipes só refazem o que a própria pessoa acabou de gerar.
 */
import { gereSistema } from '../usuarios/equipes.js';

const PRAZO_MS = 60 * 60_000;

function preparar(db) {
  db.exec('CREATE TABLE IF NOT EXISTS emissor_pedidos_autores (numero TEXT NOT NULL, categoria TEXT NOT NULL, quem TEXT NOT NULL, em TEXT NOT NULL, PRIMARY KEY (numero, categoria))');
}

/** Uma linha por categoria: "PÇS/CXS" e "PÇS-CXS" são PÇS e CXS. */
const separar = (categorias) => [...new Set(categorias.flatMap((c) => String(c).split(/[-/,]/)).map((c) => c.trim()).filter(Boolean))];

export function registrarAutor(db, { numero, categorias, quem }) {
  if (!quem) return esquecerAutor(db, numero);
  preparar(db);
  const gravar = db.prepare('INSERT OR REPLACE INTO emissor_pedidos_autores (numero, categoria, quem, em) VALUES (?, ?, ?, ?)');
  const em = new Date().toISOString();
  for (const categoria of separar(categorias)) gravar.run(numero, categoria, quem, em);
}

/** Excluído ou renumerado, o número deixa de ter autor. */
export function esquecerAutor(db, numero) {
  preparar(db);
  db.prepare('DELETE FROM emissor_pedidos_autores WHERE numero = ?').run(String(numero));
}

/** `categorias` são as do pedido que seria substituído: a pessoa tem de ter gerado todas, há pouco. */
export function podeSubstituir(db, { papel, quem, numero, categorias }) {
  if (gereSistema(papel)) return true;
  if (!quem) return false;
  preparar(db);
  const busca = db.prepare('SELECT quem, em FROM emissor_pedidos_autores WHERE numero = ? AND categoria = ?');
  const alvo = separar(categorias);
  return alvo.length > 0 && alvo.every((categoria) => {
    const linha = busca.get(numero, categoria);
    return Boolean(linha) && linha.quem === quem && Date.now() - Date.parse(linha.em) <= PRAZO_MS;
  });
}
