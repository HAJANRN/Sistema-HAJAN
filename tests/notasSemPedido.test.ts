import assert from 'node:assert/strict';
import { test } from 'node:test';
import { notasSemPedido } from '../server/notasSemPedido.js';

const nota = (chave: string, extra: Record<string, unknown> = {}) => ({
  chave,
  numero: chave,
  casamento: `${chave}-1`,
  inst_filial: null,
  emissao: '2026-12-10T08:00:00',
  destinatario: 'CLIENTE A',
  valor: 100,
  peso_liquido: 10,
  ...extra,
});

test('nota cuja Inst. Filial é de um pedido não aparece', () => {
  const lista = notasSemPedido([nota('1', { inst_filial: '1546288' })], ['1.546.288'], []);
  assert.equal(lista.length, 0);
});

test('nota faturada em algum pedido não aparece', () => {
  const lista = notasSemPedido([nota('2')], [], ['2-1']);
  assert.equal(lista.length, 0);
});

test('notas sem pedido da mesma Inst. Filial viram uma carga só, com totais', () => {
  const lista = notasSemPedido(
    [nota('3', { inst_filial: '900001' }), nota('4', { inst_filial: '900001', destinatario: 'CLIENTE B', emissao: '2026-12-09T08:00:00' })],
    ['111.111'],
    [],
  );
  assert.equal(lista.length, 1);
  assert.equal(lista[0].instFilial, '900001');
  assert.equal(lista[0].data, '2026-12-09');
  assert.equal(lista[0].notas.length, 2);
  assert.equal(lista[0].kg, 20);
  assert.equal(lista[0].valor, 200);
  assert.deepEqual(lista[0].clientes, ['CLIENTE A', 'CLIENTE B']);
});

test('nota sem Inst. Filial fica separada, uma por nota', () => {
  const lista = notasSemPedido([nota('5'), nota('6')], [], []);
  assert.equal(lista.length, 2);
  assert.equal(lista[0].instFilial, null);
});
