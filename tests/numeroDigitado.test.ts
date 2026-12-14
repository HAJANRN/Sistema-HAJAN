import assert from 'node:assert/strict';
import { test } from 'node:test';
import { daNota, deAnomalia, lerNumero } from '../src/anomalias/formulario.ts';
import type { Anomalia } from '../src/anomalias/regras.ts';
import { lerQuantidade, mostrarQuantidade } from '../src/vendas/venda.ts';

test('anomalia: ponto de milhar não vira decimal', () => {
  assert.equal(lerNumero('1.200'), 1200);
  assert.equal(lerNumero('1.234,56'), 1234.56);
  assert.equal(lerNumero('12,5'), 12.5);
  assert.equal(lerNumero('12.5'), 12.5);
  assert.equal(lerNumero(''), null);
  assert.ok(Number.isNaN(lerNumero('abc')));
});

test('anomalia: valor salvo reabre e salva igual, mesmo com três casas', () => {
  const ficha = deAnomalia({ peso_faltante: 1.234 } as Anomalia);

  assert.equal(lerNumero(ficha.peso_faltante), 1.234);
});

test('venda: quantidade aceita decimal enquanto é digitada e milhar com ponto', () => {
  assert.equal(lerQuantidade('12,'), 12);
  assert.equal(lerQuantidade('12,5'), 12.5);
  assert.equal(lerQuantidade('1.200'), 1200);
  assert.equal(lerQuantidade('1.200,5'), 1200.5);
  assert.equal(lerQuantidade(''), 0);
  assert.equal(mostrarQuantidade(12.5), '12,5');
  assert.equal(lerQuantidade(mostrarQuantidade(1.234)), 1.234);
});

test('zero à esquerda não é milhar, e decimal sem o zero continua valendo', () => {
  assert.equal(lerNumero('0.500'), 0.5);
  assert.equal(lerQuantidade(',5'), 0.5);
  assert.equal(lerQuantidade('.5'), 0.5);
});

test('peso e valor vindos da NF entram na ficha sem virar milhar', () => {
  const ficha = daNota({ peso_liquido: 987.654, valor: 12.345 });

  assert.equal(lerNumero(ficha.peso_faturado), 987.654);
  assert.equal(lerNumero(ficha.valor_faturado), 12.345);
});
