import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const { registrarAutor, podeSubstituir } = await import('../server/emissor/autorDoPedido.js' as string);
const pode = (db: DatabaseSync, categorias: string[]) => podeSubstituir(db, { papel: 'vendas', quem: 'ana', numero: '1', categorias });

test('uma categoria que só contém o nome da outra não libera a substituição', () => {
  const db = new DatabaseSync(':memory:');
  registrarAutor(db, { numero: '1', categorias: ['XPÇSCXS'], quem: 'ana' });

  assert.equal(pode(db, ['PÇS']), false);
  assert.equal(pode(db, ['CXS']), false);
});

test('é preciso ter gerado todas as categorias do pedido que sai', () => {
  const db = new DatabaseSync(':memory:');
  registrarAutor(db, { numero: '1', categorias: ['PÇS'], quem: 'ana' });

  assert.equal(pode(db, ['PÇS']), true);
  assert.equal(pode(db, ['PÇS', 'CXS']), false);
  assert.equal(pode(db, []), false);
  registrarAutor(db, { numero: '1', categorias: ['CXS'], quem: 'ana' });
  assert.equal(pode(db, ['PÇS', 'CXS']), true);
});
