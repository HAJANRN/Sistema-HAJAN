import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filtrarPedidos, noPeriodo, numerosParaBaixar, opcoesDeClientes, periodoDoAtalho, porCliente } from '../src/vendas/carteira.ts';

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

const datados = [
  pedido('1', { cliente: 'B LOJA', embarque: '02/01/2027', totalValor: 50, totalKg: 90 }),
  pedido('2', { cliente: 'A LOJA', embarque: '20/12/2026', totalValor: 500, totalKg: 10 }),
  pedido('3', { cliente: 'B LOJA', embarque: '21/12/2026', totalValor: 20, totalKg: 5 }),
  pedido('4', { cliente: 'C LOJA', embarque: '', totalValor: 900, totalKg: 1 }),
];

test('filtra o embarque entre duas datas, inclusive; sem data só entra quando não há período', () => {
  assert.deepEqual(numeros(noPeriodo(datados, { de: '2026-12-21', ate: '2027-01-02' })), ['1', '3']);
  assert.deepEqual(numeros(noPeriodo(datados, { de: '', ate: '2026-12-20' })), ['2']);
  assert.deepEqual(numeros(noPeriodo(datados, { de: '', ate: '' })), ['1', '2', '3', '4']);
});

test('atalhos de data contam a partir de hoje e atravessam o ano', () => {
  assert.deepEqual(periodoDoAtalho('passou', '2026-12-22'), { de: '', ate: '2026-12-21' });
  assert.deepEqual(periodoDoAtalho('7dias', '2026-12-28'), { de: '2026-12-28', ate: '2027-01-03' });
  assert.deepEqual(periodoDoAtalho('30dias', '2026-12-22'), { de: '2026-12-22', ate: '2027-01-20' });
  assert.deepEqual(periodoDoAtalho('qualquer', '2026-12-22'), { de: '', ate: '' });
});

test('lista os clientes em ordem, com a quantidade de pedidos de cada', () => {
  assert.deepEqual(opcoesDeClientes(datados).map((o) => [o.valor, o.contagem]), [['A LOJA', 1], ['B LOJA', 2], ['C LOJA', 1]]);
});

test('ordena clientes e pedidos por embarque, valor ou peso; sem data fica por último', () => {
  const nomes = (ordem: 'embarque' | 'embarque-desc' | 'valor' | 'valor-menor' | 'peso') => porCliente(datados, ordem).map((g) => g.cliente);
  assert.deepEqual(nomes('embarque'), ['A LOJA', 'B LOJA', 'C LOJA']);
  assert.deepEqual(nomes('embarque-desc'), ['B LOJA', 'A LOJA', 'C LOJA']);
  assert.deepEqual(nomes('valor'), ['C LOJA', 'A LOJA', 'B LOJA']);
  assert.deepEqual(nomes('valor-menor'), ['B LOJA', 'A LOJA', 'C LOJA']);
  assert.deepEqual(nomes('peso'), ['B LOJA', 'A LOJA', 'C LOJA']);
  assert.deepEqual(numeros(porCliente(datados, 'embarque')[1].pedidos), ['3', '1']);
});
