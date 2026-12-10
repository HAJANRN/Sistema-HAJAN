import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PECAS_POR_CASADA, produtosDaCasada } from '../src/montagem/casada.ts';

const catalogo = ['358723', '371833', '371831', '367646', '366073', '366081', '367630'].map((codigo) => ({
  codigo,
  descricao: codigo,
  unidade: 'pç',
  peso: 10,
  categoria: 'PÇS',
  rotulo: codigo,
}));
const codigos = (...args: Parameters<typeof produtosDaCasada>) => produtosDaCasada(...args)?.map((p) => p.codigo) ?? null;

test('cada casada leva 2 de cada: dianteiro, traseiro e ponta de agulha', () => {
  assert.equal(PECAS_POR_CASADA, 2);
  assert.deepEqual(codigos('boi', catalogo), ['358723', '371833', '371831']);
  assert.deepEqual(codigos('vaca', catalogo), ['367646', '366073', '366081']);
});

test('quem só aceita sem fralda leva a ponta de agulha de boi sem fralda', () => {
  assert.deepEqual(codigos('boi', catalogo, true), ['358723', '371833', '367630']);
});

test('sem um dos produtos no cadastro, não lança a casada pela metade', () => {
  assert.equal(codigos('boi', catalogo.filter((p) => p.codigo !== '371833')), null);
});
