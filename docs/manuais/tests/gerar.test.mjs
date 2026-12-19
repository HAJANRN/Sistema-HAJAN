import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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

test('{MANUAL} no capítulo vira o id do manual (foto diferente em cada um)', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-cap-'));
  try {
    fs.writeFileSync(path.join(pasta, 'entrar.html'), '<h2>Entrar</h2><img src="FOTOS/menu-{MANUAL}.png">');
    assert.match(montarHtml('adm', { pasta, soDe: ['entrar'] }), /menu-adm\.png/);
    assert.match(montarHtml('logistica', { pasta, soDe: ['entrar'] }), /menu-logistica\.png/);
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true });
  }
});
