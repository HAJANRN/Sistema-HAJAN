import assert from 'node:assert/strict';
import { test } from 'node:test';
import { podeCorrigirPedido } from '../src/acessos.ts';

test('corrigir pedido pelo Histórico é só de TI e Administração', () => {
  assert.equal(podeCorrigirPedido('ti'), true);
  assert.equal(podeCorrigirPedido('administracao'), true);
  assert.equal(podeCorrigirPedido('logistica'), false);
  assert.equal(podeCorrigirPedido('vendas'), false);
  assert.equal(podeCorrigirPedido('operacao'), false);
});
