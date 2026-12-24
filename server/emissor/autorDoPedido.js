/**
 * Quem gerou cada pedido por último. TI e Administração substituem qualquer pedido; as outras
 * equipes só refazem o que a própria pessoa acabou de gerar.
 */
import { gereSistema } from '../usuarios/equipes.js';

const PRAZO_MS = 60 * 60_000;

function preparar(db) {
  db.exec('CREATE TABLE IF NOT EXISTS emissor_pedidos_autores (numero TEXT NOT NULL, categoria TEXT NOT NULL, quem TEXT NOT NULL, em TEXT NOT NULL, PRIMARY KEY (numero, categoria))');
}

export function registrarAutor(db, { numero, categoria, quem }) {
  preparar(db);
  db.prepare('INSERT OR REPLACE INTO emissor_pedidos_autores (numero, categoria, quem, em) VALUES (?, ?, ?, ?)')
    .run(numero, String(categoria), quem, new Date().toISOString());
}

/** `categorias` são as do pedido que seria substituído. */
export function podeSubstituir(db, { papel, quem, numero, categorias }) {
  if (gereSistema(papel)) return true;
  preparar(db);
  const [ultimo] = db
    .prepare('SELECT categoria, quem, em FROM emissor_pedidos_autores WHERE numero = ? ORDER BY em DESC')
    .all(numero)
    .filter((linha) => categorias.some((c) => linha.categoria.includes(c)));
  return Boolean(ultimo) && ultimo.quem === quem && Date.now() - Date.parse(ultimo.em) <= PRAZO_MS;
}
