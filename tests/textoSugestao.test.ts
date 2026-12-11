import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  itensPorCliente,
  numVeiculo,
  ordenarCargas,
  parteDaCarga,
  resumoDoDia,
  seloDaCarga,
  textoDaCarga,
  toneladas,
  type CargaSugerida,
} from '../src/cargas/textoSugestao.ts';

const carga: CargaSugerida = {
  embarque: '2026-12-10',
  regiao: 'Grande Natal',
  unidade: 'DMT',
  temperatura: 'RESFRIADO',
  capacidade: 16000,
  kg: 16000,
  fecha: true,
  previsao: false,
  outraUnidade: false,
  itens: [{ numero: '123', cliente: 'CLIENTE TESTE', codigo: '40', descricao: 'COXAO MOLE RESFRIADO', kg: 16000 }],
};
const parcial: CargaSugerida = { ...carga, fecha: false, kg: 7600 };

test('texto da carga para pedir a alocação', () => {
  const texto = textoDaCarga(carga);
  for (const parte of ['DMT', '10/12/2026', 'Resfriado', 'CLIENTE TESTE', 'pedido 123', '40 ', '16.000 kg']) {
    assert.ok(texto.includes(parte), `falta "${parte}" em:\n${texto}`);
  }
  assert.ok(!texto.includes('previsão'));
  assert.match(textoDaCarga({ ...carga, previsao: true }), /previsão/);
  assert.match(textoDaCarga(parcial), /As outras 8,4 t ficam para outros representantes/);
  assert.equal(numVeiculo(16000), 'num caminhão');
  assert.equal(numVeiculo(28000), 'numa carreta');
});

test('selo diz se os nossos pedidos enchem o veículo ou se ele é dividido', () => {
  assert.equal(seloDaCarga(carga), 'Nossos pedidos enchem o caminhão');
  assert.equal(seloDaCarga({ ...carga, capacidade: 28000, kg: 28000 }), 'Nossos pedidos enchem a carreta');
  assert.equal(seloDaCarga(parcial), 'Carga dividida com outros representantes');
  assert.equal(toneladas(16000), '16,0 t');
});

test('parte da carga que é nossa e quanto sobra', () => {
  assert.deepEqual(parteDaCarga(parcial), { percentual: 48, resto: 8400 });
  assert.deepEqual(parteDaCarga(carga), { percentual: 100, resto: 0 });
});

test('itens juntos por cliente, com o total de cada um', () => {
  const item = carga.itens[0]!;
  const grupos = itensPorCliente([
    { ...item, kg: 1000 },
    { ...item, cliente: 'OUTRO', kg: 500 },
    { ...item, numero: '124', kg: 200 },
  ]);
  assert.deepEqual(
    grupos.map((g) => [g.cliente, g.kg, g.itens.length]),
    [
      ['CLIENTE TESTE', 1200, 2],
      ['OUTRO', 500, 1],
    ],
  );
});

test('resumo do dia soma o que está nas cargas e o que ficou de fora', () => {
  const falta = { ...carga.itens[0]!, embarque: '2026-12-10', kg: 300 };
  assert.deepEqual(resumoDoDia([carga, parcial], [falta]), { cargas: 2, kg: 23600, falta: 300 });
});

test('cargas em ordem crescente ou decrescente de peso, sem mexer na lista original', () => {
  const lista = [parcial, carga, { ...parcial, kg: 3000 }];
  assert.deepEqual(ordenarCargas(lista, 'sugerida').map((c) => c.kg), [7600, 16000, 3000]);
  assert.deepEqual(ordenarCargas(lista, 'crescente').map((c) => c.kg), [3000, 7600, 16000]);
  assert.deepEqual(ordenarCargas(lista, 'decrescente').map((c) => c.kg), [16000, 7600, 3000]);
  assert.equal(lista[0]!.kg, 7600);
});
