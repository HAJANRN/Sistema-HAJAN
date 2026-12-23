import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { categoriaDoClone, prepararClonesPorCategoria } from '../server/emissor/emissorIdentidade.js';
import { emitidoDe } from '../server/emissor/gestaoEmitidos.js';

test('migra clones antigos e permite repetir número em outra categoria', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE emissor_pedidos_semana (
      numero TEXT, categoria TEXT, sigla TEXT, data_embarque TEXT
    );
    CREATE TABLE emissor_pedidos_clonagem (
      numero TEXT PRIMARY KEY, criado_em TEXT, payload TEXT
    );
    INSERT INTO emissor_pedidos_semana VALUES ('1', 'CHQ', 'AAA', '2026-12-01');
    INSERT INTO emissor_pedidos_semana VALUES ('1', 'SPG', 'BBB', '2026-12-02');
    INSERT INTO emissor_pedidos_clonagem VALUES (
      '1', '2026-12-01', '{"numero":"1","entregas":[{"produtos":[{"categoria":"CHQ"}]}]}'
    );
  `);

  prepararClonesPorCategoria(db);
  db.prepare(
    'INSERT INTO emissor_pedidos_clonagem (numero, categoria, criado_em, payload) VALUES (?, ?, ?, ?)',
  ).run('1', 'SPG', '2026-12-02', JSON.stringify({ numero: '1', categoria: 'SPG', entregas: [] }));

  assert.deepEqual(
    db.prepare('SELECT numero, categoria FROM emissor_pedidos_clonagem ORDER BY categoria').all()
      .map((linha) => ({ numero: linha.numero, categoria: linha.categoria })),
    [
      { numero: '1', categoria: 'CHQ' },
      { numero: '1', categoria: 'SPG' },
    ],
  );
  assert.equal(emitidoDe(db, '1', 'CHQ')?.categoria, 'CHQ');
  assert.equal(emitidoDe(db, '1', 'SPG')?.categoria, 'SPG');
  assert.throws(() => emitidoDe(db, '1'), { status: 409 });
  db.close();
});

test('usa categorias do histórico para clones legados sem categoria nos produtos', () => {
  assert.equal(categoriaDoClone({ entregas: [] }, ['CHQ', 'SPG']), 'CHQ-SPG');
});
