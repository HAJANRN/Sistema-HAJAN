import assert from 'node:assert/strict';
import { test } from 'node:test';

const { comPreco, completarPelaNota } = await import('../server/anomalias/produtosDaNota.js' as string);

const item = (produto: string, faturado_kg: number | null = null, quebra_kg: number | null = null, preco: number | null = null) => ({
  produto, faturado_kg, quebra_kg, preco,
});
const nota = [item('371833 Traseiro Boi Casado', 2241.4), item('358723 Dianteiro Boi c/ Cupim Casado', 2072.2)];
const valores = { '371833': 59397.1, '358723': 54913.3 };

test('o preço por kg vem do valor do produto na nota', () => {
  assert.deepEqual(comPreco(nota, valores).map((i: { preco: number }) => i.preco), [26.5, 26.5]);
});

test('linha sem nome ganha o produto de mesmo peso, e a linha só com nome ganha os dados da nota', () => {
  const ce = [item('', 2072.2, 15.716, 26.5), item('TRASEIRO SERROTE BOV KG')];
  assert.deepEqual(completarPelaNota(ce, comPreco(nota, valores)), [
    item('358723 Dianteiro Boi c/ Cupim Casado', 2072.2, 15.716, 26.5),
    item('TRASEIRO SERROTE BOV KG', 2241.4, null, 26.5),
  ]);
});

test('o que a equipe digitou manda', () => {
  const ce = [item('371833 Traseiro', 2000, 10, 30)];
  assert.deepEqual(completarPelaNota(ce, comPreco(nota, valores)), ce);
});

test('sem saber qual é o produto, a linha fica como está', () => {
  // peso que não é de nenhum produto, e nome de um corte que sobrou como dianteiro
  const semPeso = [item('', 999, 1), item('', 888)];
  assert.deepEqual(completarPelaNota(semPeso, nota), semPeso);
  const outroCorte = [item('358723 Dianteiro', 2072.2), item('COXÃO DURO')];
  assert.deepEqual(completarPelaNota(outroCorte, nota)[1], item('COXÃO DURO'));
});

test('dois produtos com o mesmo peso não são adivinhados', () => {
  const iguais = [item('1 A', 100), item('2 B', 100)];
  assert.deepEqual(completarPelaNota([item('', 100, 1)], iguais), [item('', 100, 1)]);
});

test('"&" e "E" no nome são o mesmo cliente, para achar a nota dele', async () => {
  const { mesmoCliente } = await import('../server/cadastros/mesmoCliente.js' as string);
  assert.ok(mesmoCliente('MEDEIROS & MEDEIROS DISTRIBUIDORA', 'MEDEIROS E MEDEIROS DISTRIBUIDORA'));
  assert.ok(mesmoCliente('MEDEIROS&MEDEIROS', 'Medeiros e Medeiros Ltda'));
  assert.equal(mesmoCliente('MEDEIROS & SILVA', 'MEDEIROS E MEDEIROS'), false);
});
