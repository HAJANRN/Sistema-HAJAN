import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const d = await import('../server/cadastros/emailCarroDestinatarios.js' as string);

/** Endereços fictícios: o repositório é público. */
function banco() {
  const db = new DatabaseSync(':memory:');
  d.prepararEmailCarro(db);
  return db;
}

test('sem nada gravado devolve listas vazias', () => {
  assert.deepEqual(d.lerDestinatarios(banco()), { para: [], cc: [] });
});

test('grava, normaliza e lê de volta', () => {
  const db = banco();
  d.salvarDestinatarios(db, { para: ' a@exemplo.com ', cc: 'b@exemplo.com; c@exemplo.com,\nB@exemplo.com' });
  assert.deepEqual(d.lerDestinatarios(db), { para: ['a@exemplo.com'], cc: ['b@exemplo.com', 'c@exemplo.com'] });
});

test('aceita listas e substitui o que havia', () => {
  const db = banco();
  d.salvarDestinatarios(db, { para: ['x@exemplo.com'], cc: [] });
  d.salvarDestinatarios(db, { para: ['y@exemplo.com'], cc: ['z@exemplo.com'] });
  assert.deepEqual(d.lerDestinatarios(db), { para: ['y@exemplo.com'], cc: ['z@exemplo.com'] });
});

test('recusa endereço inválido sem gravar nada', () => {
  const db = banco();
  d.salvarDestinatarios(db, { para: 'ok@exemplo.com', cc: '' });
  assert.throws(() => d.salvarDestinatarios(db, { para: 'sem-arroba', cc: '' }), /sem-arroba/);
  assert.deepEqual(d.lerDestinatarios(db), { para: ['ok@exemplo.com'], cc: [] });
});
