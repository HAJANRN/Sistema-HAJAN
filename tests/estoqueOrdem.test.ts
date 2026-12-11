import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ordenarLinhas, type LinhaMatriz, type OrdemEstoque } from '../src/vendas/estoque.ts';

const linha = (descricao: string, total: number, preco: number | null): LinhaMatriz => ({
  produto: { codigo: descricao, descricao, unidades: ['AFT'], quantidades: { AFT: total }, preco, regua: null },
  total,
});
const linhas = [linha('PATINHO', 500, 30), linha('ACÉM', 100, null), linha('MAMINHA', 900, 45), linha('ALCATRA', 300, 38)];
const nomes = (ordem: OrdemEstoque) => ordenarLinhas(linhas, ordem).map((l) => l.produto.descricao);

test('cada opção de ordem do estoque', () => {
  assert.deepEqual(nomes('nome'), ['ACÉM', 'ALCATRA', 'MAMINHA', 'PATINHO']);
  assert.deepEqual(nomes('mais-kg'), ['MAMINHA', 'PATINHO', 'ALCATRA', 'ACÉM']);
  assert.deepEqual(nomes('menos-kg'), ['ACÉM', 'ALCATRA', 'PATINHO', 'MAMINHA']);
});

test('por preço, quem está sem preço fica no fim', () => {
  assert.deepEqual(nomes('menor-preco'), ['PATINHO', 'ALCATRA', 'MAMINHA', 'ACÉM']);
  assert.deepEqual(nomes('maior-preco'), ['MAMINHA', 'ALCATRA', 'PATINHO', 'ACÉM']);
});

test('ordenar não mexe na lista original', () => {
  ordenarLinhas(linhas, 'nome');
  assert.equal(linhas[0]!.produto.descricao, 'PATINHO');
});
