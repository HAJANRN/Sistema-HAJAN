import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outrosComAInstrucao, perguntaInstrucaoRepetida } from '../src/instrucaoRepetida.ts';

const pedido = (id: string, number: number, route: string, shipDate: string | null, branchInstruction: string | null) => ({
  id, number, route, shipDate, branchInstruction,
});
const pedidos = [
  pedido('cxs-3871-r0-nvr', 3871, 'NVR', '2026-12-11', null),
  pedido('cxs-3873-r0-cgr', 3873, 'CGR', '2026-12-11', '984.917'),
  pedido('cxs-3876-r0-nvr', 3876, 'NVR', '2026-12-14', '556475'),
  pedido('cxs-3877-r0-mzl', 3877, 'MZL', '2026-12-14', ''),
];

test('"984917" digitado bate com "984.917" de outro pedido', () => {
  assert.deepEqual(outrosComAInstrucao(pedidos, 'cxs-3871-r0-nvr', '984917'), [{ number: 3873, route: 'CGR', shipDate: '2026-12-11' }]);
});

test('o próprio pedido não conta contra si mesmo', () => {
  assert.deepEqual(outrosComAInstrucao(pedidos, 'cxs-3873-r0-cgr', '984.917'), []);
});

test('menos de 4 dígitos não conta', () => {
  assert.deepEqual(outrosComAInstrucao([pedido('a', 1, 'X', null, '123')], 'b', '123'), []);
});

test('pedido sem instrução não conta', () => {
  assert.deepEqual(outrosComAInstrucao(pedidos, 'cxs-3871-r0-nvr', ''), []);
  assert.deepEqual(outrosComAInstrucao(pedidos, 'cxs-3871-r0-nvr', '5564'), []);
});

test('a pergunta cita número, rota e dia/mês', () => {
  const texto = perguntaInstrucaoRepetida('984.917', [{ number: 3873, route: 'CGR', shipDate: '2026-12-11' }]);
  assert.match(texto, /984\.917.*3873.*CGR.*11\/12/);
  assert.match(texto, /Salvar mesmo assim\?/);
});

test('outra revisão do mesmo número não conta como outro pedido', () => {
  const r0 = pedido('cxs-3740-r0-sta', 3740, 'STA', '2026-11-10', '339.365');
  const r1 = pedido('cxs-3740-r1-sta', 3740, 'STA', '2026-11-10', '339365');
  assert.deepEqual(outrosComAInstrucao([r0, r1], 'cxs-3740-r1-sta', '339365'), []);
});
