import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  invoicesForDelivery,
  invoicesForProduct,
  type BillingInvoice,
  type Delivery,
  type DeliveryProduct,
  type Order,
} from '../src/types.ts';

const entrega = (seq: number, name: string, kg: number): Delivery =>
  ({ seq, name, city: '', weightKg: kg, products: [{ code: '100', kg }] }) as unknown as Delivery;

const nota = (client: string, kg: number): BillingInvoice =>
  ({ number: client, client, kg, items: [{ code: '100', kg }] }) as unknown as BillingInvoice;

const pedido = (deliveries: Delivery[], invoices: BillingInvoice[]): Order =>
  ({ deliveries, billing: { invoices } }) as unknown as Order;

const clientesDaEntrega = (order: Order, index: number) =>
  invoicesForDelivery(order, order.deliveries[index]).map((invoice) => invoice.client);

test('nota é vinculada ao produto pelo código informado nos itens da NF', () => {
  const notas: BillingInvoice[] = [
    { number: '321317', series: null, date: null, client: null, city: null, kg: 9, value: 1, items: [{ code: '37', kg: 9 }] },
    { number: '321319', series: null, date: null, client: null, city: null, kg: 4, value: 1, items: [{ code: '41', kg: 4 }] },
    { number: '321321', series: null, date: null, client: null, city: null, kg: 1, value: 1 },
  ];
  const produto = (code: string): DeliveryProduct => ({ code, name: 'Produto', kg: null });

  assert.deepEqual(invoicesForProduct(notas, produto('37')).map((invoice) => invoice.number), ['321317']);
  assert.deepEqual(invoicesForProduct(notas, produto('41')).map((invoice) => invoice.number), ['321319']);
  assert.deepEqual(invoicesForProduct(notas, produto('99')), []);
});

test('nota com quebra de peso fica no cliente do nome, não no que pediu o mesmo peso', () => {
  const order = pedido(
    [entrega(1, 'MERCADO ALFA', 500), entrega(2, 'MERCADO BETA', 495)],
    [nota('MERCADO ALFA', 495)],
  );

  assert.deepEqual(clientesDaEntrega(order, 0), ['MERCADO ALFA']);
  assert.deepEqual(clientesDaEntrega(order, 1), []);
});

test('duas notas do mesmo produto vão cada uma para o seu cliente', () => {
  const order = pedido(
    [entrega(1, 'MERCADO ALFA', 500), entrega(2, 'MERCADO BETA', 495)],
    [nota('MERCADO ALFA', 495), nota('MERCADO BETA', 490)],
  );

  assert.deepEqual(clientesDaEntrega(order, 0), ['MERCADO ALFA']);
  assert.deepEqual(clientesDaEntrega(order, 1), ['MERCADO BETA']);
});

test('nota sem loja no nome continua indo pelo peso exato', () => {
  const order = pedido(
    [entrega(1, 'MERCADO ALFA', 500), entrega(2, 'MERCADO BETA', 300)],
    [nota('CD CENTRAL', 300)],
  );

  assert.deepEqual(clientesDaEntrega(order, 1), ['CD CENTRAL']);
});

test('filial que o ERP chama pelo nome da matriz continua indo pelo peso', () => {
  const order = pedido(
    [entrega(1, 'CASA MODELO', 500), entrega(2, 'CASA MODELO FILIAL NORTE', 300)],
    [nota('CASA MODELO', 300)],
  );

  assert.deepEqual(clientesDaEntrega(order, 1), ['CASA MODELO']);
});

test('destino explícito da remessa ganha do nome genérico da central e do peso ausente', () => {
  const order = pedido(
    [
      { seq: 1, name: 'GP COM. ALIMENTOS', city: 'BARAUNA', weightKg: null, products: [] },
      { seq: 2, name: 'MFM ATACADISTA', city: 'AREIA BRANCA', weightKg: null, products: [] },
      { seq: 3, name: 'COM. QUEIROZ & CIA', city: 'MOSSORO', weightKg: null, products: [] },
    ],
    [{
      number: '119373',
      series: '1',
      client: 'CENTRAL DE DISTRIBUICAO QUEIROZ LTDA',
      city: 'MOSSORO',
      kg: 1515,
      value: 1,
      deliverySeq: 3,
      remessas: [{ number: '119374', series: '1' }],
    }],
  );

  assert.deepEqual(clientesDaEntrega(order, 0), []);
  assert.deepEqual(clientesDaEntrega(order, 1), []);
  assert.deepEqual(clientesDaEntrega(order, 2), ['CENTRAL DE DISTRIBUICAO QUEIROZ LTDA']);
});

test('lojas da mesma rede: a quebra de peso não joga a nota na outra praça', () => {
  const order = pedido(
    [entrega(1, 'REDE BOA NORTE', 500), entrega(2, 'REDE BOA SUL', 495)],
    [nota('REDE BOA NORTE', 495)],
  );

  assert.deepEqual(clientesDaEntrega(order, 0), ['REDE BOA NORTE']);
});

test('nota um pouco mais pesada que o pedido continua no cliente do nome', () => {
  const order = pedido(
    [entrega(1, 'MERCADO ALFA', 500), entrega(2, 'MERCADO BETA', 505)],
    [nota('MERCADO ALFA', 505)],
  );

  assert.deepEqual(clientesDaEntrega(order, 0), ['MERCADO ALFA']);
  assert.deepEqual(clientesDaEntrega(order, 1), []);
});

test('sem faturamento, o botão vem da nota do Drive; com faturamento, o Drive é ignorado', () => {
  const doDrive = { number: '900', series: '1', client: 'Cliente Drive', kg: 1, value: 1, date: '2026-12-08', kind: 'venda' as const };
  const semErp = { type: 'CXS', billing: null, deliveries: [{ seq: 1, name: 'Loja', notasDrive: [doDrive] }] } as never;
  assert.deepEqual(invoicesForDelivery(semErp, (semErp as never as { deliveries: never[] }).deliveries[0]), [doDrive]);

  const erp = { number: '1', series: '1', client: 'Loja', kg: 1, value: 1, date: '2026-12-08', kind: 'venda' };
  const comErp = { type: 'CXS', billing: { invoices: [erp] }, deliveries: [{ seq: 1, name: 'Loja', notasDrive: [doDrive] }] } as never;
  assert.deepEqual(invoicesForDelivery(comErp, (comErp as never as { deliveries: never[] }).deliveries[0]), [erp]);
});
