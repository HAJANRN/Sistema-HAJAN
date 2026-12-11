import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contarSemInstrucao, faltaInstrucao } from '../src/semInstrucao.ts';

test('some assim que a instrução é preenchida na tela, antes de o servidor responder', () => {
  assert.equal(faltaInstrucao({ semInstrucao: true, branchInstruction: null }), true);
  assert.equal(faltaInstrucao({ semInstrucao: true, branchInstruction: '700.001' }), false);
  assert.equal(faltaInstrucao({ semInstrucao: false, branchInstruction: null }), false);
  assert.equal(faltaInstrucao({ branchInstruction: null }), false);
});

test('revisões do mesmo pedido contam uma vez', () => {
  const p = { semInstrucao: true, branchInstruction: null, number: 3500, route: 'ITB' };
  assert.equal(contarSemInstrucao([p, { ...p }, { ...p, route: 'SEN' }, { ...p, number: 3501, semInstrucao: false }]), 2);
});
