import assert from 'node:assert/strict';
import { test } from 'node:test';
import { avisosNovos, maiorId } from '../src/notificacoes/novas.ts';

const aviso = (ids: number[], lida = false) => ({ ids, lida });

test('na primeira leitura nada vira pop-up, para não despejar o que já estava lá', () => {
  assert.deepEqual(avisosNovos([aviso([5])], null), []);
});

test('só os não lidos que passaram do último visto viram pop-up', () => {
  const velho = aviso([3]);
  const novo = aviso([7, 6]);
  const lido = aviso([9], true);
  assert.deepEqual(avisosNovos([novo, lido, velho], 5), [novo]);
});

test('grupo antigo que ganhou uma repetição nova volta a aparecer', () => {
  const grupo = aviso([8, 2]);
  assert.deepEqual(avisosNovos([grupo], 5), [grupo]);
});

test('maiorId de lista vazia é zero', () => {
  assert.equal(maiorId([]), 0);
  assert.equal(maiorId([2, 9, 4]), 9);
});
