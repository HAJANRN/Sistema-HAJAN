import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { cidadesPorCodigo, comCidade } from '../server/cadastros/cidadeDoCliente.js';

test('código no lugar da cidade vira a cidade do cadastro', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE emissor_clientes (nome_formatado TEXT, cidade TEXT, uf TEXT)');
  db.prepare('INSERT INTO emissor_clientes VALUES (?, ?, ?)').run('LOJA UM (1234567)', 'NATAL', 'RN');
  const mapa = cidadesPorCodigo(db);
  assert.deepEqual(comCidade({ seq: 1, city: '1234567', uf: '' }, mapa), { seq: 1, city: 'NATAL', uf: 'RN' });
  // código desconhecido e cidade de verdade ficam como estão
  assert.equal(comCidade({ city: '7654321', uf: '' }, mapa).city, '7654321');
  assert.equal(comCidade({ city: 'CAUCAIA', uf: '' }, mapa).city, 'CAUCAIA');
});

test('banco sem o cadastro não quebra', () => {
  assert.equal(cidadesPorCodigo(new DatabaseSync(':memory:')).size, 0);
});
