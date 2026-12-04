import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chaveCidade, criarBuscaCoordenada, distanciaKm } from '../src/montagem/coordenadas.ts';
import { MUNICIPIOS } from '../src/montagem/municipios.ts';

test('chave da cidade ignora acento, maiúscula e espaços, e exige a UF', () => {
  assert.equal(chaveCidade(' macaíba ', 'rn'), 'MACAIBA|RN');
  assert.equal(chaveCidade('São  José de Mipibu', 'RN'), 'SAO JOSE DE MIPIBU|RN');
  assert.equal(chaveCidade('NATAL', null), null);
  assert.equal(chaveCidade('', 'RN'), null);
});

test('cidade de mesmo nome em UFs diferentes não se confunde', () => {
  const busca = criarBuscaCoordenada([
    ['Santa Luzia', 'RN', -6.0, -36.0],
    ['Santa Luzia', 'PB', -7.0, -36.9],
  ]);
  assert.equal(busca('SANTA LUZIA', 'PB')?.lat, -7.0);
  assert.equal(busca('Santa Luzia', 'CE'), null);
  assert.equal(busca(null, 'RN'), null);
});

test('distância em linha reta (haversine)', () => {
  assert.ok(Math.abs(distanciaKm({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }) - 111.19) < 0.1);
  assert.equal(distanciaKm({ lat: -5, lon: -35 }, { lat: -5, lon: -35 }), 0);
});

test('tabela do IBGE acha as cidades das cargas e da saída', () => {
  assert.ok(MUNICIPIOS.length > 5500);
  const busca = criarBuscaCoordenada(MUNICIPIOS);
  assert.ok(busca('REDENÇÃO', 'PA'));
  assert.ok(busca('Macaíba', 'RN'));
  assert.ok(busca('NATAL', 'RN'));
  assert.equal(busca('NATAL', 'PA'), null);
});
