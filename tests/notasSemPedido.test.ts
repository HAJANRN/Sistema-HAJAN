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

const { completarInstrucao } = await import('../server/notasSemPedido.js' as string);
const { textoDaCargaSemPedido } = await import('../src/emissor/solicitacao.ts' as string);

test('carga sem pedido ganha a instrução e a unidade da carteira, ou a instrução da nota', () => {
  const grupos = [
    { instFilial: '737477', notas: [{ instrucao: '111' }], clientes: [] },
    { instFilial: '500001', notas: [{ instrucao: '222' }], clientes: [] },
    { instFilial: null, notas: [{}], clientes: [] },
  ];
  const r = completarInstrucao(grupos, [{ instrucao: '26382453', inst_filial: '737.477', unidade: 'MZL' }]);
  assert.deepEqual(r.map((g: { instrucao: string; unidade: string }) => [g.instrucao, g.unidade]), [['26382453', 'MZL'], ['222', ''], ['', '']]);
});

test('e-mail de instrução fechada usa a instrução; sem ela, cita as notas', () => {
  const com = textoDaCargaSemPedido({ instFilial: '737477', instrucao: '26382453', unidade: 'MZL', notas: [{ numero: '10' }], clientes: [] }, { hora: 9, assinatura: 'Ana' });
  assert.match(com, /^Bom dia,/);
  assert.match(com, /JBS - 26382453 \(MZL - 737477\)/);
  assert.match(com, /Ana$/);
  const sem = textoDaCargaSemPedido({ instFilial: null, instrucao: '', unidade: '', notas: [{ numero: '10' }, { numero: '11' }], clientes: ['CLIENTE X'] }, { hora: 15, assinatura: '' });
  assert.match(sem, /instrução fechada das notas fiscais 10, 11 \(CLIENTE X\)/);
  assert.match(sem, /^Boa tarde,/);
});
