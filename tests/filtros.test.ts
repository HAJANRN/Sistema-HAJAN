import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combina, mesDe, mesesComPedidos, normalizar, rotuloMes, rotuloMesCurto } from '../src/filtros.ts';

test('pesquisa ignora acento e maiúscula', () => {
  assert.equal(normalizar('  Açougue São JOSÉ '), 'acougue sao jose');
  assert.equal(combina('AÇOUGUE SÃO JOSÉ', 'acougue'), true);
  assert.equal(combina('Picanha Bovina', 'PICANHA'), true);
});

test('pesquisa com várias palavras exige todas, em qualquer ordem', () => {
  const nome = 'CENTRAL COM. DIST. ALIMENTOS BOMFIM FILIAL';
  assert.equal(combina(nome, 'bomfim filial'), true);
  assert.equal(combina(nome, 'filial bomfim'), true);
  assert.equal(combina(nome, 'bomfim matriz'), false);
});

test('pesquisa vazia combina com tudo', () => {
  assert.equal(combina('qualquer coisa', ''), true);
  assert.equal(combina('qualquer coisa', '   '), true);
});

test('mês da data de entrega', () => {
  assert.equal(mesDe('2026-11-27'), '2026-11');
  assert.equal(mesDe(null), null);
  assert.equal(mesDe(''), null);
  assert.equal(mesDe('27/11/2026'), null);
});

test('rótulos do mês', () => {
  assert.equal(rotuloMes('2026-11'), 'Novembro de 2026');
  assert.equal(rotuloMes('2027-03'), 'Março de 2027');
  assert.equal(rotuloMesCurto('2026-11'), 'Nov/2026');
  assert.equal(rotuloMesCurto('2026-02'), 'Fev/2026');
});

test('meses com pedidos, do mais recente para o mais antigo, com contagem', () => {
  const meses = mesesComPedidos([
    { deliveryDate: '2026-10-30' },
    { deliveryDate: '2026-11-02' },
    { deliveryDate: '2026-11-27' },
    { deliveryDate: null },
    { deliveryDate: '2025-12-15' },
  ]);
  assert.deepEqual(meses, [
    { mes: '2026-11', pedidos: 2 },
    { mes: '2026-10', pedidos: 1 },
    { mes: '2025-12', pedidos: 1 },
  ]);
});
