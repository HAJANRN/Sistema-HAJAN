import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  diferencaPedido,
  excluirCorrecoes,
  listarCorrecoes,
  registrarCorrecao,
  renumerarCorrecoes,
} from '../server/cargas/correcoesPedido.js';

const produto = (codigo: string, qtd: number, preco = 10) => ({ codigo, descricao: `Produto ${codigo}`, qtd, unidade: 'kg', preco });
const entrega = (pedidoJbs: string, cliente: string, extra = {}) => ({
  cliente,
  pedido_jbs: pedidoJbs,
  instrucao: '111',
  inst_filial: '222',
  produtos: [produto('1', 100)],
  ...extra,
});
const pedido = (entregas: unknown[], extra = {}) => ({ data_embarque: '18/12/2026', data_entrega: '22/12/2026', entregas, ...extra });

test('pedido igual não tem mudança', () => {
  const p = pedido([entrega('10', 'A')]);
  assert.deepEqual(diferencaPedido(p, structuredClone(p)), []);
});

test('data, inclusão no começo e remoção, sem acusar as entregas que só mudaram de posição', () => {
  const antes = pedido([entrega('10', 'A'), entrega('20', 'B')]);
  const depois = pedido([entrega('30', 'C'), entrega('10', 'A')], { data_embarque: '19/12/2026' });
  assert.deepEqual(diferencaPedido(antes, depois), ['Embarque: 18/12/2026 → 19/12/2026', 'Entrega incluída: C', 'Entrega retirada: B']);
});

test('produto trocado, quantidade, preço e instrução', () => {
  const antes = pedido([entrega('10', 'A', { produtos: [produto('1', 100), produto('2', 5)] })]);
  const depois = pedido([entrega('10', 'A', { instrucao: '', produtos: [produto('1', 120, 11), produto('3', 5)] })]);
  assert.deepEqual(diferencaPedido(antes, depois), [
    'A — instrução: 111 → —',
    'A — Produto 1: 100 kg → 120 kg',
    'A — Produto 1, preço: 10 → 11',
    'A — incluído: Produto 3 (5 kg)',
    'A — retirado: Produto 2 (5 kg)',
  ]);
});

test('o nome mostrado é o do cliente final, e o peso do ESC entra na lista', () => {
  const esc = (kg: number) => entrega('10', 'ESC X (0)', { cliente_jbs: 'LOJA Y (5)', peso_manual: kg, produtos: [] });
  assert.deepEqual(diferencaPedido(pedido([esc(100)]), pedido([esc(150)])), ['ESC X - LOJA Y — peso: 100 kg → 150 kg']);
});

test('as correções são separadas por categoria e acompanham renumeração e exclusão', () => {
  const db = new DatabaseSync(':memory:');
  registrarCorrecao(db, { numero: '5', categoria: 'PÇS', mudancas: ['x'], cartao: true }, '2026-12-18T10:00:00.000Z');
  registrarCorrecao(db, { numero: '5', categoria: 'CXS', mudancas: [], cartao: false }, '2026-12-18T11:00:00.000Z');
  renumerarCorrecoes(db, '5', 'PÇS', '6');
  excluirCorrecoes(db, '5', 'CXS');
  assert.deepEqual(listarCorrecoes(db), [
    { numero: '6', categoria: 'PÇS', corrigidoEm: '2026-12-18T10:00:00.000Z', mudancas: ['x'], cartao: true },
  ]);
});
