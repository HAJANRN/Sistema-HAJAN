import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filtrarCarros, type FiltroCarros } from '../src/cargas/filtrarCarros.ts';
import { mondayOf } from '../src/utils.ts';
import { productKey } from '../src/types.ts';
import { entrega, pedido } from './fixturasCargas.ts';

const base: FiltroCarros = { tipo: 'todos', situacao: 'todas', pesquisa: '', periodo: 'tudo', data: '2026-12-09' };
const numeros = (lista: { number: number }[]) => lista.map((p) => p.number);

test('mondayOf devolve a segunda-feira da semana', () => {
  assert.equal(mondayOf('2026-12-09'), '2026-12-07');
  assert.equal(mondayOf('2026-12-13'), '2026-12-07', 'domingo pertence à semana que começou na segunda anterior');
  assert.equal(mondayOf('2026-12-07'), '2026-12-07');
});

test('periodo "dia" só traz a data escolhida', () => {
  const lista = [
    pedido({ id: 'a', number: 1, deliveryDate: '2026-12-09' }),
    pedido({ id: 'b', number: 2, deliveryDate: '2026-12-10' }),
  ];
  assert.deepEqual(numeros(filtrarCarros(lista, { ...base, periodo: 'dia' })), [1]);
});

test('periodo "semana" vai de segunda a domingo', () => {
  const lista = [
    pedido({ id: 'a', number: 1, deliveryDate: '2026-12-06' }),
    pedido({ id: 'b', number: 2, deliveryDate: '2026-12-07' }),
    pedido({ id: 'c', number: 3, deliveryDate: '2026-12-13' }),
    pedido({ id: 'd', number: 4, deliveryDate: '2026-12-14' }),
  ];
  assert.deepEqual(numeros(filtrarCarros(lista, { ...base, periodo: 'semana' })), [2, 3]);
});

test('pedido sem deliveryDate só aparece em "tudo", por último', () => {
  const lista = [
    pedido({ id: 'a', number: 1, deliveryDate: null }),
    pedido({ id: 'b', number: 2, deliveryDate: '2026-12-09' }),
  ];
  assert.deepEqual(numeros(filtrarCarros(lista, { ...base, periodo: 'tudo' })), [2, 1]);
  assert.deepEqual(numeros(filtrarCarros(lista, { ...base, periodo: 'semana' })), [2]);
  assert.deepEqual(numeros(filtrarCarros(lista, { ...base, periodo: 'dia' })), [2]);
});

test('na mesma data ordena por tipo e depois por número', () => {
  const lista = [
    pedido({ id: 'a', number: 5, type: 'CHQ', deliveryDate: '2026-12-09' }),
    pedido({ id: 'b', number: 9, type: 'CXS', deliveryDate: '2026-12-09' }),
    pedido({ id: 'c', number: 3, type: 'CXS', deliveryDate: '2026-12-09' }),
    pedido({ id: 'd', number: 7, type: 'PCS', deliveryDate: '2026-12-09' }),
  ];
  assert.deepEqual(numeros(filtrarCarros(lista, base)), [7, 3, 9, 5]);
});

test('tipo filtra por tipo de pedido; "todos" não filtra', () => {
  const lista = [
    pedido({ id: 'a', number: 1, type: 'CXS' }),
    pedido({ id: 'b', number: 2, type: 'PCS' }),
  ];
  assert.deepEqual(numeros(filtrarCarros(lista, { ...base, tipo: 'CXS' })), [1]);
  assert.deepEqual(numeros(filtrarCarros(lista, { ...base, tipo: 'todos' })).sort(), [1, 2]);
});

test('situacao "finalizado" traz só carros finalizados', () => {
  const lista = [
    pedido({ id: 'a', number: 1, deliveries: [entrega({ status: 'entregue' })] }),
    pedido({ id: 'b', number: 2, deliveries: [entrega({ status: 'pendente' })] }),
  ];
  assert.deepEqual(numeros(filtrarCarros(lista, { ...base, situacao: 'finalizado' })), [1]);
  assert.deepEqual(numeros(filtrarCarros(lista, { ...base, situacao: 'a_sair' })), [2]);
});

test('pesquisa ignora acento e acha por cliente da entrega', () => {
  const lista = [
    pedido({ id: 'a', number: 1, deliveries: [entrega({ name: 'AÇOUGUE SÃO JOSÉ', city: 'MOSSORÓ' })] }),
    pedido({ id: 'b', number: 2, deliveries: [entrega({ name: 'OUTRO CLIENTE' })] }),
  ];
  assert.deepEqual(numeros(filtrarCarros(lista, { ...base, pesquisa: 'acougue jose' })), [1]);
  assert.deepEqual(numeros(filtrarCarros(lista, { ...base, pesquisa: 'mossoro' })), [1]);
});

test('pesquisa acha por placa', () => {
  const lista = [
    pedido({ id: 'a', number: 1, plates: 'ABC1D23' }),
    pedido({ id: 'b', number: 2, plates: 'XYZ9K88' }),
  ];
  assert.deepEqual(numeros(filtrarCarros(lista, { ...base, pesquisa: 'abc1d23' })), [1]);
});

test('não muda a lista recebida', () => {
  const lista = [
    pedido({ id: 'a', number: 2, deliveryDate: '2026-12-10' }),
    pedido({ id: 'b', number: 1, deliveryDate: '2026-12-09' }),
  ];
  const copia = structuredClone(lista);
  filtrarCarros(lista, base);
  assert.deepEqual(lista, copia);
});

test('filtra por mês, cliente, produto e situação do faturamento; a pesquisa acha produto', () => {
  const item = { code: '10', name: 'ALCATRA' } as never;
  const lista = [
    pedido({ id: 'a', number: 1, deliveryDate: '2026-11-30', deliveries: [entrega({ name: 'MERCADO UM', products: [item] })] }),
    pedido({ id: 'b', number: 2, deliveryDate: '2026-12-09', deliveries: [entrega({ name: 'MERCADO DOIS', status: 'entregue' })] }),
  ];
  const com = (extra: Partial<FiltroCarros>) => numeros(filtrarCarros(lista, { ...base, ...extra }));
  assert.deepEqual(com({ mes: '2026-11' }), [1]);
  assert.deepEqual(com({ cliente: 'MERCADO DOIS' }), [2]);
  assert.deepEqual(com({ produto: productKey(item) }), [1]);
  assert.deepEqual(com({ faturamento: 'finalizado' }), [2]);
  assert.deepEqual(com({ pesquisa: 'alcatra' }), [1]);
});
