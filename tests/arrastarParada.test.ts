import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moverParaPosicao, passoDeRolagem, posicaoPeloPonteiro } from '../src/montagem/arrastarParada.ts';

const paradas = ['A', 'B', 'C', 'D'].map((chave) => ({ chave }));
const chaves = (lista: { chave: string }[]) => lista.map((p) => p.chave).join('');

test('a posição é quantas outras paradas têm o meio antes do ponteiro', () => {
  // meios dos blocos A, C e D (B é o que está sendo arrastado)
  const meios = [10, 50, 90];
  assert.equal(posicaoPeloPonteiro(meios, 0), 0);
  assert.equal(posicaoPeloPonteiro(meios, 30), 1);
  assert.equal(posicaoPeloPonteiro(meios, 70), 2);
  assert.equal(posicaoPeloPonteiro(meios, 500), 3);
});

test('o ponteiro em cima do meio de um bloco não troca de lugar', () => {
  assert.equal(posicaoPeloPonteiro([10, 50, 90], 50), 1);
});

test('mover leva a parada para a nova posição e mantém a ordem das outras', () => {
  assert.equal(chaves(moverParaPosicao(paradas, 'A', 2)), 'BCAD');
  assert.equal(chaves(moverParaPosicao(paradas, 'D', 0)), 'DABC');
  assert.equal(chaves(moverParaPosicao(paradas, 'B', 3)), 'ACDB');
});

test('mover para o mesmo lugar ou com chave desconhecida devolve a mesma lista', () => {
  assert.equal(moverParaPosicao(paradas, 'C', 2), paradas);
  assert.equal(moverParaPosicao(paradas, 'Z', 1), paradas);
});

test('posição fora da lista é limitada às pontas e não altera a original', () => {
  assert.equal(chaves(moverParaPosicao(paradas, 'B', 99)), 'ACDB');
  assert.equal(chaves(moverParaPosicao(paradas, 'C', -5)), 'CABD');
  assert.equal(chaves(paradas), 'ABCD');
});

test('perto da borda de início rola para trás, perto da de fim rola para frente', () => {
  assert.equal(passoDeRolagem(30, 0, 800), -24);
  assert.equal(passoDeRolagem(770, 0, 800), 24);
});

test('longe das bordas não rola, e a borda é relativa ao início do contêiner', () => {
  assert.equal(passoDeRolagem(400, 0, 800), 0);
  assert.equal(passoDeRolagem(160, 100, 900), 0);
});
