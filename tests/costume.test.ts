import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sugerirCostume, type Costume } from '../src/montagem/costume.ts';

const costume: Costume = {
  A: { codigos: ['P2', 'P1'], numero: '2601', data: '2026-11-08' },
  B: { codigos: ['P1'], numero: '2600', data: '2026-11-01' },
  C: { codigos: ['P1'], numero: '2602', data: '2026-11-02' },
  D: { codigos: ['P3'], numero: '2610', data: '2026-11-20' },
};
// chave da loja (minúscula) → chave do cliente (maiúscula); 'x' não tem cliente
const cliente = (chave: string) => (chave === 'x' ? null : chave.toUpperCase());
const parada = (chave: string, grupo_id: number | null = null, temProduto = false) => ({ chave, grupo_id, temProduto });

test('loja com histórico usa os próprios produtos', () => {
  const r = sugerirCostume([parada('a')], costume, cliente, () => []);
  assert.deepEqual(r, { sugestoes: [{ chave: 'a', codigos: ['P2', 'P1'], de: 'loja' }], semHistorico: [] });
});

test('loja sem histórico usa o produto mais comum do grupo; empate pelo mais recente', () => {
  const r = sugerirCostume([parada('n', 1)], costume, cliente, () => ['n', 'b', 'c', 'd']);
  assert.deepEqual(r.sugestoes, [{ chave: 'n', codigos: ['P1'], de: 'grupo' }]);
  const empate = sugerirCostume([parada('n', 1)], costume, cliente, () => ['n', 'b', 'd']);
  assert.deepEqual(empate.sugestoes, [{ chave: 'n', codigos: ['P3'], de: 'grupo' }]);
});

test('sem cliente, sem grupo ou grupo sem histórico fica em semHistorico', () => {
  const r = sugerirCostume([parada('x'), parada('n'), parada('m', 2)], costume, cliente, () => ['m', 'x']);
  assert.deepEqual(r, { sugestoes: [], semHistorico: ['x', 'n', 'm'] });
});

test('loja cujo cliente não foi achado ainda acha o histórico pelo código da loja', () => {
  // nome do cliente não resolveu (null), mas a loja tem o código 'B' que está no histórico
  const r = sugerirCostume([parada('q')], costume, () => [null, 'B'], () => []);
  assert.deepEqual(r.sugestoes, [{ chave: 'q', codigos: ['P1'], de: 'loja' }]);
});

test('parada que já tem produto não entra em nada (segundo clique não duplica)', () => {
  const r = sugerirCostume([parada('a', null, true), parada('n', null, true)], costume, cliente, () => []);
  assert.deepEqual(r, { sugestoes: [], semHistorico: [] });
});
