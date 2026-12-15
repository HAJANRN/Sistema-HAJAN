import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { horasDoAmbiente } from '../server/config.js';

const NOME = 'FRIBOI_SESSAO_TESTE_HORAS';
let avisos: string[] = [];
const originalWarn = console.warn;

beforeEach(() => {
  avisos = [];
  console.warn = (...partes: unknown[]) => {
    avisos.push(partes.join(' '));
  };
});
afterEach(() => {
  console.warn = originalWarn;
});

test('variável ausente usa o padrão sem avisar', () => {
  assert.equal(horasDoAmbiente(NOME, 2, {}), 2);
  assert.equal(avisos.length, 0);
});

test('número finito maior que zero é aceito, inclusive fracionário', () => {
  assert.equal(horasDoAmbiente(NOME, 2, { [NOME]: '6' }), 6);
  assert.equal(horasDoAmbiente(NOME, 2, { [NOME]: '0.5' }), 0.5);
  assert.equal(avisos.length, 0);
});

test('valor inválido cai no padrão com um único aviso que cita a variável', () => {
  for (const ruim of ['', '  ', '2h', '0', '-1', 'NaN', 'Infinity']) {
    avisos = [];
    assert.equal(horasDoAmbiente(NOME, 12, { [NOME]: ruim }), 12, JSON.stringify(ruim));
    assert.equal(avisos.length, 1, JSON.stringify(ruim));
    assert.match(avisos[0], new RegExp(NOME));
  }
});
