import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filtrarPedidos, numerosParaBaixar, porCliente } from '../src/vendas/carteira.ts';

const pedido = (numero: string, extra: Record<string, unknown> = {}) => ({
  numero,
  operacao: 'Venda-C/Mov',
  codigo: '900001',
  cliente: 'MERCADO EXEMPLO',
  endereco: 'RUA A, MOSSORÓ, RN',
  embarque: '07/12/2026',
  totalValor: 100,
  totalKg: 10,
  produtos: ['100001 FÍGADO DE TESTE'],
  avisos: [] as string[],
  repetidoDe: null as string | null,
  ...extra,
});

const pedidos = [
  pedido('11111111'),
  pedido('22222222', { cliente: 'ARMAZEM MODELO', produtos: ['100002 COSTELA DE TESTE'], avisos: ['Bloqueado (LIMITE)'] }),
  pedido('33333333', { repetidoDe: '11111111' }),
];
const numeros = (lista: { numero: string }[]) => lista.map((p) => p.numero);

test('busca por cliente, número, cidade ou produto, sem ligar para acento e ordem', () => {
  assert.deepEqual(numeros(filtrarPedidos(pedidos, 'armazem', 'todos')), ['22222222']);
  assert.deepEqual(numeros(filtrarPedidos(pedidos, '3333', 'todos')), ['33333333']);
  assert.deepEqual(numeros(filtrarPedidos(pedidos, 'mossoro figado', 'todos')), ['11111111', '33333333']);
  assert.deepEqual(numeros(filtrarPedidos(pedidos, '  ', 'todos')), ['11111111', '22222222', '33333333']);
  assert.deepEqual(filtrarPedidos(pedidos, 'picanha', 'todos'), []);
});

test('filtra os pedidos com aviso e os repetidos, junto com a busca', () => {
  assert.deepEqual(numeros(filtrarPedidos(pedidos, '', 'aviso')), ['22222222']);
  assert.deepEqual(numeros(filtrarPedidos(pedidos, '', 'repetidos')), ['33333333']);
  assert.deepEqual(filtrarPedidos(pedidos, 'armazem', 'repetidos'), []);
});

test('agrupa por cliente em ordem alfabética, somando sem os repetidos', () => {
  const grupos = porCliente(pedidos);
  assert.deepEqual(grupos.map((g) => g.cliente), ['ARMAZEM MODELO', 'MERCADO EXEMPLO']);
  assert.equal(grupos[1].pedidos.length, 2);
  assert.equal(grupos[1].totalValor, 100);
  assert.equal(grupos[1].totalKg, 10);
  assert.equal(grupos[1].comAviso, 0);
  assert.equal(grupos[0].comAviso, 1);
});

test('baixar em lote nunca leva os repetidos', () => {
  assert.deepEqual(numerosParaBaixar(pedidos), ['11111111', '22222222']);
});
