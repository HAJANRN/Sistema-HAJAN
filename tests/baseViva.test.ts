import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mudancasDaBase } from '../src/emissor/baseViva.ts';
import type { BaseEmissor } from '../src/emissor/tipos.ts';

const cliente = (codigo: string, prazo: string) => ({ codigo, nome: `C (${codigo})`, prazo }) as BaseEmissor['clientes'][number];
const produto = (codigo: string, extra = {}) =>
  ({ codigo, descricao: 'P', rotulo: 'P', unidade: 'pç', peso: 15, categoria: 'PÇS', ...extra }) as BaseEmissor['produtos'][number];
const base = (clientes: BaseEmissor['clientes'], produtos: BaseEmissor['produtos']) => ({ clientes, produtos }) as BaseEmissor;

test('acha prazo de cliente e dados de produto que mudaram', () => {
  const velha = base([cliente('1', '21 dias'), cliente('2', '7 dias')], [produto('9'), produto('8')]);
  const nova = base([cliente('1', '21/28/35 dias'), cliente('2', '7 dias')], [produto('9', { peso: 12, descricao: 'P novo' }), produto('8')]);
  const mudancas = mudancasDaBase(velha, nova);
  assert.deepEqual(mudancas.map((m) => [m.entidade, m.codigo]), [['cliente', '1'], ['produto', '9']]);
  assert.deepEqual(mudancas[0].antes, { prazo_padrao: '21 dias' });
  assert.deepEqual(mudancas[1].mudou, { descricao: 'P novo', peso: 12 });
  assert.equal(mudancas[1].antes.peso, 15);
});

test('cliente ou produto novo, código 0 e base igual não geram mudança', () => {
  const velha = base([cliente('0', 'a'), cliente('1', 'x')], [produto('9')]);
  const nova = base([cliente('0', 'b'), cliente('1', 'x'), cliente('3', 'y')], [produto('9'), produto('10')]);
  assert.deepEqual(mudancasDaBase(velha, nova), []);
});
