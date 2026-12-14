import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agruparPorCliente, faturamentoDasEntregas, situacaoDaEntrega, situacaoDoPedido } from '../src/cargas/faturamento.ts';
import type { BillingInvoice, OrderBilling } from '../src/types.ts';
import { entrega, pedido } from './fixturasCargas.ts';

const nota = (number: string, over: Partial<BillingInvoice> = {}): BillingInvoice =>
  ({ number, series: '1', date: null, client: 'LOJA UM', city: 'NATAL', kg: 10, value: 100, ...over });
const billing = (invoices: BillingInvoice[]) => ({ invoices }) as unknown as OrderBilling;

test('sem nota de venda é não faturado; só devolução não conta', () => {
  assert.equal(situacaoDoPedido(pedido({ deliveries: [entrega()] })), 'nao_faturado');
  assert.equal(situacaoDoPedido(pedido({ deliveries: [entrega()], billing: billing([]) })), 'nao_faturado');
  assert.equal(situacaoDoPedido(pedido({ deliveries: [entrega()], billing: billing([nota('1', { kind: 'devolucao' })]) })), 'nao_faturado');
});

test('com nota de venda, do faturamento ou do Drive, é faturado', () => {
  assert.equal(situacaoDoPedido(pedido({ deliveries: [entrega()], billing: billing([nota('1')]) })), 'faturado');
  assert.equal(situacaoDoPedido(pedido({ deliveries: [entrega({ notasDrive: [nota('2')] })] })), 'faturado');
});

test('finalizado vale mais que faturado, e a parada ESC não segura o pedido', () => {
  const feito = entrega({ status: 'entregue' });
  assert.equal(situacaoDoPedido(pedido({ deliveries: [feito], billing: billing([nota('1')]) })), 'finalizado');
  assert.equal(situacaoDoPedido(pedido({ deliveries: [entrega({ name: 'ESC TESTE' }), { ...feito, seq: 2 }] })), 'finalizado');
});

test('por entrega: conta quantas paradas já têm nota, sem a ESC', () => {
  const carro = pedido({
    deliveries: [
      entrega({ seq: 1, name: 'ESC TESTE' }),
      entrega({ seq: 2, notasDrive: [nota('7')] }),
      entrega({ seq: 3 }),
    ],
  });
  assert.deepEqual(faturamentoDasEntregas(carro), { comNota: 1, total: 2 });
  assert.equal(situacaoDaEntrega(carro, carro.deliveries[1]), 'faturado');
  assert.equal(situacaoDaEntrega(carro, carro.deliveries[2]), 'nao_faturado');
  assert.equal(situacaoDaEntrega(carro, entrega({ status: 'recusado' })), 'finalizado');
});

test('agrupa as entregas do mesmo cliente na mesma cidade, na ordem em que aparecem', () => {
  const grupos = agruparPorCliente([
    entrega({ seq: 1, name: 'LOJA UM', city: 'NATAL' }),
    entrega({ seq: 2, name: 'LOJA DOIS', city: 'NATAL' }),
    entrega({ seq: 3, name: 'LOJA UM ', city: 'NATAL' }),
    entrega({ seq: 4, name: 'LOJA UM', city: 'MOSSORÓ' }),
  ]);
  assert.deepEqual(grupos.map((g) => g.entregas.map((e) => e.seq)), [[1, 3], [2], [4]]);
});
