import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seloDaCarga, textoDaCarga, toneladas, type CargaSugerida } from '../src/cargas/textoSugestao.ts';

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

test('texto da carga para pedir a alocação', () => {
  const texto = textoDaCarga(carga);
  for (const parte of ['DMT', '10/12/2026', 'Resfriado', 'CLIENTE TESTE', 'pedido 123', '40 ', '16.000 kg']) {
    assert.ok(texto.includes(parte), `falta "${parte}" em:\n${texto}`);
  }
  assert.ok(!texto.includes('previsão'));
  assert.match(textoDaCarga({ ...carga, previsao: true }), /previsão/);
});

test('selo da carga', () => {
  assert.equal(seloDaCarga(carga), 'Fecha caminhão');
  assert.equal(seloDaCarga({ ...carga, capacidade: 28000, kg: 28000 }), 'Fecha carreta');
  assert.equal(seloDaCarga({ ...carga, fecha: false, kg: 7600 }), 'Incompleta, faltam 8,4 t');
  assert.equal(toneladas(16000), '16,0 t');
});
