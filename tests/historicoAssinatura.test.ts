import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lerHistorico, quemAssina } from '../src/screens/historicoTexto.ts';

test('mudança automática mostra quem a fez, não "sistema"', () => {
  const [registro] = lerHistorico('16/12/2026 15:50 · maria · Instrução da filial: "1" → "2"');
  assert.equal(registro.automatico, true);
  assert.equal(quemAssina(registro), 'maria');
});

test('nota escrita à mão mostra o autor; linha antiga sem carimbo fica sem nome', () => {
  const [antiga, nota] = lerHistorico('16/12/2026 15:50 · joao · ligar para o cliente\ntexto antigo');
  assert.equal(quemAssina(nota), 'joao');
  assert.equal(quemAssina(antiga), '');
});
