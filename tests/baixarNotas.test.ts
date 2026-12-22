import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unzipSync } from 'fflate';
import { notasDoPedido, zipDasNotas } from '../src/cargas/baixarNotas.ts';

const pedido = {
  billing: { invoices: [{ number: '10', series: '1' }, { number: '11', series: '1', remessas: [{ number: '12', series: '1' }] }] },
  deliveries: [{ notasDrive: [{ number: '10', series: '1' }, { number: '13', series: '1' }] }, {}],
} as never;

test('junta faturamento, remessas e notas do Drive sem repetir', () => {
  assert.deepEqual(notasDoPedido(pedido).map((n) => n.number), ['10', '11', '12', '13']);
  assert.deepEqual(notasDoPedido({ deliveries: [] } as never), []);
});

test('o zip leva as notas com DANFE e diz quais faltaram (sem PDF no Drive ou com erro)', async () => {
  const pdfs = { '10-1': 'a', '11-1': 'b', '12-1': 'c' };
  const baixar = async (url: string) => (url.includes('/b/') ? null : new Uint8Array([url.length]));
  const r = await zipDasNotas(notasDoPedido(pedido), pdfs, baixar);
  assert.deepEqual(Object.keys(unzipSync(r.zip!)).sort(), ['DANFE 10-1.pdf', 'DANFE 12-1.pdf']);
  assert.deepEqual(r.faltando, ['11', '13']);
  assert.equal((await zipDasNotas(notasDoPedido(pedido), {}, baixar)).zip, null);
});

test('avisa o andamento a cada nota, inclusive a que faltou', async () => {
  const passos: number[] = [];
  await zipDasNotas(notasDoPedido(pedido), { '10-1': 'a' }, async () => new Uint8Array([1]), (n) => passos.push(n));
  assert.deepEqual(passos, [1, 2, 3, 4]);
});
