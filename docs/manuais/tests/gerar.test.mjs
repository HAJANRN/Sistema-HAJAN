import assert from 'node:assert/strict';
import { test } from 'node:test';
import { montarHtml } from '../gerar.mjs';
import { MANUAIS } from '../manuais.mjs';

test('cada manual tem os capítulos do desenho', () => {
  const comuns = ['entrar', 'chat', 'revisor', 'caixaria', 'carne-com-osso', 'vendas', 'historico', 'cargas', 'dashboard'];
  assert.deepEqual(MANUAIS.logistica.capitulos, comuns);
  assert.deepEqual(MANUAIS.adm.capitulos, [...comuns, 'cadastros', 'usuarios', 'registro']);
});

test('capítulo ausente é erro, não PDF incompleto', () => {
  assert.throws(() => montarHtml('adm', { pasta: 'nao-existe' }), /entrar/);
});
