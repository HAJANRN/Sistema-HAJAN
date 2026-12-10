import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filtrarEstoque, nomeSemCodigo, textoParaCliente, type ItemEstoque } from '../src/vendas/estoque.ts';

const item = (codigo: string, descricao: string, disponibilidade: number): ItemEstoque => ({
  codigo,
  descricao,
  disponibilidade,
  estoquePronto: 0,
  carteiraAlocada: 0,
  reprocesso: 0,
  producaoPrevista: 0,
});

test('textoParaCliente ignora zero e negativo e usa formato brasileiro', () => {
  const texto = textoParaCliente({
    data: '2026-12-10',
    itens: [item('1', 'RABO BOV CONG (121)', 16712.118), item('2', 'SEM ESTOQUE', 0), item('3', 'NEGATIVO', -5)],
  });
  assert.equal(texto, 'Disponível em 10/12/2026\nRABO BOV CONG (121): 16.712,1 kg');
});

test('textoParaCliente mantém nome com vírgula, aspas e acento', () => {
  const texto = textoParaCliente({ data: '2026-12-10', itens: [item('9', 'COSTELA "JANELÃO", C/OSSO', 1234.5)] });
  assert.ok(texto.includes('COSTELA "JANELÃO", C/OSSO: 1.234,5 kg'));
});

test('filtrarEstoque busca sem acento, por código ou descrição', () => {
  const itens = [item('370918', 'COSTELA JANELÃO', 1), item('121', 'RABO BOV', 1)];
  assert.deepEqual(filtrarEstoque(itens, 'janelao').map((i) => i.codigo), ['370918']);
  assert.deepEqual(filtrarEstoque(itens, '121').map((i) => i.codigo), ['121']);
  assert.equal(filtrarEstoque(itens, '  ').length, 2);
});

test('textoParaCliente inclui unidade e temperatura quando informadas', () => {
  const texto = textoParaCliente({ data: '2026-12-11', unidade: 'CPG', temperatura: 'RESFRIADO', itens: [item('1', 'PEITO', 5)] });
  assert.equal(texto, 'Disponível em 11/12/2026 — CPG — Resfriado\nPEITO: 5 kg');
});

test('nomeTemperatura deixa só a primeira letra maiúscula', async () => {
  const { nomeTemperatura } = await import('../src/vendas/estoque.ts');
  assert.equal(nomeTemperatura('CONGELADO'), 'Congelado');
});

import { ajustarUnidades, linhasMatriz, type ProdutoDisponivel } from '../src/vendas/estoque.ts';

const prod = (codigo: string, descricao: string, quantidades: Record<string, number>): ProdutoDisponivel => ({
  codigo,
  descricao,
  unidades: Object.keys(quantidades),
  quantidades,
  preco: null,
  regua: null,
});

test('linhasMatriz mostra só produtos com estoque em alguma unidade marcada e soma o total delas', () => {
  const produtos = [prod('1', 'RABO', { AFT: 10, CPG: 5 }), prod('2', 'FÍGADO', { CPG: 7 }), prod('3', 'LÍNGUA', { DMT: 1 })];
  const linhas = linhasMatriz(produtos, ['AFT', 'CPG'], '');
  assert.deepEqual(linhas.map((l) => [l.produto.codigo, l.total]), [['1', 15], ['2', 7]]);
  assert.deepEqual(linhasMatriz(produtos, ['AFT'], '').map((l) => l.produto.codigo), ['1']);
  assert.deepEqual(linhasMatriz(produtos, [], ''), []);
});

test('linhasMatriz busca por nome (sem acento) ou código', () => {
  const produtos = [prod('10', 'FÍGADO BOV', { AFT: 1 }), prod('20', 'RABO', { AFT: 1 })];
  assert.deepEqual(linhasMatriz(produtos, ['AFT'], 'figado').map((l) => l.produto.codigo), ['10']);
  assert.deepEqual(linhasMatriz(produtos, ['AFT'], '20').map((l) => l.produto.codigo), ['20']);
});

test('ajustarUnidades começa em AFT (ou na primeira) e depois só tira as que sumiram', () => {
  assert.deepEqual(ajustarUnidades(null, ['CPG', 'AFT']), ['AFT']);
  assert.deepEqual(ajustarUnidades(null, ['CPG', 'DMT']), ['CPG']);
  assert.deepEqual(ajustarUnidades(null, []), []);
  assert.deepEqual(ajustarUnidades(['AFT', 'DMT'], ['AFT', 'CPG']), ['AFT']);
  assert.deepEqual(ajustarUnidades([], ['AFT']), []);
});

test('nomeSemCodigo tira o código repetido no fim do nome e mantém o resto', () => {
  assert.equal(nomeSemCodigo('RABO BOV CONG (121)', '121'), 'RABO BOV CONG');
  assert.equal(nomeSemCodigo('COSTELA (JANELA) BOV', '121'), 'COSTELA (JANELA) BOV');
  assert.equal(nomeSemCodigo('(121)', '121'), '(121)');
});
