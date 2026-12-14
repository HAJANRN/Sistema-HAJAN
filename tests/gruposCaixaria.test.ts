import assert from 'node:assert/strict';
import { test } from 'node:test';
import { indicesDaBusca, pesoDoGrupo, placasDoGrupo, resumoDosGrupos } from '../src/emissor/grupos.ts';

const grupo = (sigla: string, unidade: string, instFilial: string, tipo: string, pesos: number[], placas: string[] = []) => ({
  sigla, unidade, instFilial,
  status: { tipo },
  linhas: pesos.map((peso) => ({ peso })),
  entregas: placas.map((placa) => ({ placa })),
});

const grupos = [
  grupo('AAA', 'AAA - PRIMEIRA', '100001', 'pendente', [4000, 5000], ['AAA1A11', 'AAA1A11', '']),
  grupo('BBB', '', '100002', 'provavel', [3000]),
  grupo('CCC', 'CCC - TERCEIRA', '', 'gerado', [2000]),
];

test('o resumo conta a provável como sem pedido e soma só o que falta gerar', () => {
  assert.deepEqual(resumoDosGrupos(grupos), { total: 3, semPedido: 2, comPedido: 1, pesoAGerar: 12000 });
  assert.deepEqual(resumoDosGrupos([]), { total: 0, semPedido: 0, comPedido: 0, pesoAGerar: 0 });
});

test('a busca acha por sigla, nome da unidade ou Inst. Filial', () => {
  assert.deepEqual(indicesDaBusca(grupos, ''), [0, 1, 2]);
  assert.deepEqual(indicesDaBusca(grupos, ' bbb '), [1]);
  assert.deepEqual(indicesDaBusca(grupos, 'terceira'), [2]);
  assert.deepEqual(indicesDaBusca(grupos, '100001'), [0]);
  assert.deepEqual(indicesDaBusca(grupos, 'zzz'), []);
});

test('peso e placas do cartão', () => {
  assert.equal(pesoDoGrupo(grupos[0]), 9000);
  assert.deepEqual(placasDoGrupo(grupos[0]), ['AAA1A11']);
  assert.deepEqual(placasDoGrupo(grupos[1]), []);
});
