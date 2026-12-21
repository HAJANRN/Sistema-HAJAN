import assert from 'node:assert/strict';
import { test } from 'node:test';
import { textoDosTitulos } from '../src/emissor/titulosNoLimite.ts';

test('mostra o valor e a data da posição', () => {
  const r = textoDosTitulos(1000, '2026-12-18T14:48:51.174Z', 5000);
  assert.equal(r?.acima, false);
  assert.match(r?.texto ?? '', /títulos HAJAN R\$ 1\.000,00 · posição 18\/12/);
});

test('avisa quando os títulos passam do limite', () => {
  assert.equal(textoDosTitulos(6000, '2026-12-18T14:48:51.174Z', 5000)?.acima, true);
});

test('sem limite cadastrado não avisa', () => {
  assert.equal(textoDosTitulos(6000, '2026-12-18T14:48:51.174Z', 0)?.acima, false);
});

test('sem valor não mostra nada', () => {
  assert.equal(textoDosTitulos(undefined, '2026-12-18T14:48:51.174Z', 5000), null);
});
