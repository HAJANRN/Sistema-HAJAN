import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pesoDoPedido } from '../server/cargas/pesoDoPedido.js';

const entregas = [{ weightKg: 900 }, { weightKg: 7800.25 }, { weightKg: null }];

test('sem total do PDF, o peso do pedido é a soma das entregas', () => {
  assert.equal(pesoDoPedido(null, entregas), 8700.25);
});

test('o total do PDF vale sobre a soma; sem peso nenhum, continua sem peso', () => {
  assert.equal(pesoDoPedido(1234, entregas), 1234);
  assert.equal(pesoDoPedido(null, [{ weightKg: null }, {}]), null);
  assert.equal(pesoDoPedido(null, []), null);
});
