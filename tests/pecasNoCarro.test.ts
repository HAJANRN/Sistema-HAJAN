import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pecasNoCarro, textoDaContagem } from '../src/montagem/pecasNoCarro.ts';

const CATALOGO = new Map([
  ['T1', { unidade: 'pç', peso: 60 }],
  ['C1', { unidade: 'cx', peso: 20 }],
  ['K1', { unidade: 'kg', peso: null }],
]);
const linha = (codigo: string, qtd: number, unidade: string, peso = 1) => ({ codigo, descricao: `Produto ${codigo}`, qtd, unidade, peso });
const parada = (...produtos: ReturnType<typeof linha>[]) => ({ produtos });
const contar = (...paradas: ReturnType<typeof parada>[]) => pecasNoCarro(paradas, (codigo) => CATALOGO.get(codigo));

test('soma as peças do mesmo produto em todas as lojas', () => {
  const [t] = contar(parada(linha('T1', 4, 'pç', 60)), parada(linha('T1', 6, 'pç', 60)));
  assert.deepEqual([t.codigo, t.unidade, t.quantidade, t.aproximado, t.kg], ['T1', 'pç', 10, false, 600]);
  assert.equal(textoDaContagem(t), '10 peças');
});

test('linha digitada em kg vira peças pelo peso do cadastro, como aproximação', () => {
  const [t] = contar(parada(linha('T1', 2, 'pç', 60)), parada(linha('T1', 170, 'kg')));
  assert.deepEqual([t.quantidade, t.aproximado, t.kg], [5, true, 290]);
  assert.equal(textoDaContagem(t), 'cerca de 5 peças');
});

test('produto em caixa conta caixas; um só fica no singular', () => {
  const [c] = contar(parada(linha('C1', 1, 'cx', 20)));
  assert.equal(textoDaContagem(c), '1 caixa');
});

test('produto vendido só em kg não tem contagem', () => {
  const [k] = contar(parada(linha('K1', 300, 'kg')));
  assert.equal(k.quantidade, null);
  assert.equal(textoDaContagem(k), 'vendido em kg');
});

test('linha sem quantidade ou sem produto fica de fora', () => {
  assert.deepEqual(contar(parada(linha('T1', 0, 'pç', 60), linha('', 3, 'kg')), { produtos: undefined } as never), []);
});
