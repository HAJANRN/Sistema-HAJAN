import assert from 'node:assert/strict';
import { test } from 'node:test';
import { produtosForaDeCaixaria } from '../server/emissorRegras.js';

const produto = (codigo: string, categoria: string, descricao = `PRODUTO ${codigo}`) => ({ codigo, descricao, categoria });
const entrega = (cliente: string, produtos: ReturnType<typeof produto>[]) => ({ cliente, destino: '', produtos });

test('produtosForaDeCaixaria só vale para pedido com algum produto de caixaria', () => {
  assert.deepEqual(produtosForaDeCaixaria([entrega('LOJA (1)', [produto('1', 'PÇS'), produto('2', '')])]), []);
  assert.deepEqual(produtosForaDeCaixaria([entrega('ESC JBS - Kassius (0)', [])]), []);
});

test('lista o produto de categoria vazia ou PÇS ao lado de CXS', () => {
  const fora = produtosForaDeCaixaria([
    entrega('LOJA UM (1)', [produto('T-1', 'CXS')]),
    entrega('LOJA DOIS (2)', [produto('T-2', '', 'OUTRO'), produto('T-3', 'PÇS', 'TERCEIRO'), produto('T-4', 'SPG')]),
  ]);
  assert.deepEqual(fora, [
    { entrega: 2, codigo: 'T-2', descricao: 'OUTRO' },
    { entrega: 2, codigo: 'T-3', descricao: 'TERCEIRO' },
  ]);
});

test('ignora entrega ESC sem produtos', () => {
  assert.deepEqual(produtosForaDeCaixaria([entrega('ESC JBS - Kassius (0)', []), entrega('LOJA (1)', [produto('T-1', 'CXS')])]), []);
});

test('todos CXS, CHQ ou SPG devolve lista vazia', () => {
  assert.deepEqual(produtosForaDeCaixaria([entrega('A (1)', [produto('1', 'CXS'), produto('2', 'CHQ'), produto('3', 'SPG')])]), []);
});
