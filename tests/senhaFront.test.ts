import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DICA_SENHA, SENHA_MIN } from '../src/senha.ts';

const politica = await import('../server/usuarios/politicaSenha.js' as string);

test('o mínimo de senha das telas é o mesmo do servidor', () => {
  assert.equal(SENHA_MIN, politica.SENHA_MIN);
});

test('a dica de senha cita o mínimo vigente', () => {
  assert.ok(DICA_SENHA.includes(String(politica.SENHA_MIN)));
});
