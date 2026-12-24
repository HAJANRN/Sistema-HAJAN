import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ordenarCarros, proximaOrdem, type CampoLista } from '../src/cargas/ordemDaLista.ts';
import type { Order } from '../src/types.ts';

const carro = (number: number, extra: Partial<Order> = {}): Order =>
  ({ id: String(number), type: 'CXS', number, route: '', plates: '', deliveryDate: '2026-12-01', totalKg: null, deliveries: [], ...extra }) as Order;
const entrega = (name: string, status: string) => ({ seq: 1, name, city: 'NATAL', status }) as Order['deliveries'][number];

const carros = [
  carro(10, { route: 'MRB', plates: 'QGF5035', deliveryDate: '2026-12-29', totalKg: 900, deliveries: [entrega('Beta', 'no_cliente')] }),
  carro(9, { deliveryDate: '2026-12-24', deliveries: [entrega('Ágata', 'pendente'), entrega('Zeta', 'pendente')] }),
  carro(100, { route: 'CGR', plates: 'ABC1D23', deliveryDate: '2026-11-30', totalKg: 28106, deliveries: [entrega('Cida', 'entregue')] }),
];
const numeros = (campo: CampoLista, desc = false) => ordenarCarros(carros, { campo, desc }).map((c) => c.number);

test('cada coluna da lista ordena pelo que mostra', () => {
  assert.deepEqual(numeros('pedido'), [9, 10, 100]);
  assert.deepEqual(numeros('entrega'), [100, 9, 10]);
  assert.deepEqual(numeros('situacao'), [9, 10, 100]);
  assert.deepEqual(numeros('entregas'), [10, 100, 9]);
  assert.deepEqual(numeros('proxima'), [9, 10, 100]);
  assert.deepEqual(numeros('kg', true), [100, 10, 9]);
});

test('célula vazia fica no fim nos dois sentidos', () => {
  assert.deepEqual(numeros('rota'), [100, 10, 9]);
  assert.deepEqual(numeros('rota', true), [10, 100, 9]);
  assert.deepEqual(numeros('placas', true), [10, 100, 9]);
  assert.deepEqual(numeros('kg'), [10, 100, 9]);
});

test('sem ordem escolhida a lista fica como veio, e a original não é alterada', () => {
  assert.deepEqual(ordenarCarros(carros, null).map((c) => c.number), [10, 9, 100]);
  numeros('pedido');
  assert.deepEqual(carros.map((c) => c.number), [10, 9, 100]);
});

test('clicar na coluna alterna crescente, decrescente e ordem original', () => {
  const crescente = proximaOrdem(null, 'kg');
  assert.deepEqual(crescente, { campo: 'kg', desc: false });
  const decrescente = proximaOrdem(crescente, 'kg');
  assert.deepEqual(decrescente, { campo: 'kg', desc: true });
  assert.equal(proximaOrdem(decrescente, 'kg'), null);
  assert.deepEqual(proximaOrdem(decrescente, 'rota'), { campo: 'rota', desc: false });
});
