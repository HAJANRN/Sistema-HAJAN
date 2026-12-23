import assert from 'node:assert/strict';
import { test } from 'node:test';
import { notasSemPedido } from '../server/faturamento/notasSemPedido.js';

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

const { cargasDeCaixaria } = await import('../server/faturamento/notasSemPedido.js' as string);
const { textoDasCargasSemPedido } = await import('../src/emissor/solicitacao.ts' as string);

const grupo = (instFilial: string | null, numero: string, cliente: string) => ({ instFilial, data: '2026-12-17', kg: 10, valor: 100, clientes: [cliente], notas: [{ chave: numero, numero }] });

test('cargas da mesma instrução viram uma só, e o que não é de caixaria fica de fora', () => {
  const carteira = [
    { instrucao: '900', inst_filial: '737.477', unidade: 'MZL' },
    { instrucao: '900', inst_filial: '737292', unidade: 'MZL' },
  ];
  const r = cargasDeCaixaria([grupo('737477', '1', 'A'), grupo('737292', '2', 'B'), grupo('111111', '3', 'PECAS'), grupo(null, '4', 'X')], carteira);
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].filiais, [{ instFilial: '737477', unidade: 'MZL' }, { instFilial: '737292', unidade: 'MZL' }]);
  assert.deepEqual(r[0].notas.map((n: { numero: string }) => n.numero), ['1', '2']);
  assert.deepEqual([r[0].instrucao, r[0].kg, r[0].valor, r[0].clientes], ['900', 20, 200, ['A', 'B']]);
});

test('um e-mail só pede todas as instruções', () => {
  const texto = textoDasCargasSemPedido(
    [{ instrucao: '900', filiais: [{ instFilial: '737477', unidade: 'MZL' }] }, { instrucao: '901', filiais: [{ instFilial: '500001', unidade: 'RED' }] }],
    { hora: 9, assinatura: 'Ana' },
  );
  assert.match(texto, /das seguintes instruções/);
  assert.match(texto, /JBS - 900 \(MZL - 737477\)\nJBS - 901 \(RED - 500001\)/);
});

test('só entra o que é de dezembro de 2026 em diante', () => {
  const carteira = [{ instrucao: '900', inst_filial: '737477', unidade: 'MZL' }];
  assert.deepEqual(cargasDeCaixaria([{ ...grupo('737477', '1', 'A'), data: '2026-11-30' }], carteira), []);
  assert.equal(cargasDeCaixaria([{ ...grupo('737477', '1', 'A'), data: '2026-12-01' }], carteira).length, 1);
});
