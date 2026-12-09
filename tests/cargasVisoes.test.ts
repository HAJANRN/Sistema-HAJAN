import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isFinalizado, progressoDoCarro, proximaEntrega, situacaoDoCarro } from '../src/cargas/visoes.ts';
import { entrega, pedido } from './fixturasCargas.ts';

test('pedido sem entregas é "a_sair", não finalizado e progresso 0/0', () => {
  const vazio = pedido();
  assert.equal(situacaoDoCarro(vazio), 'a_sair');
  assert.equal(isFinalizado(vazio), false);
  assert.deepEqual(progressoDoCarro(vazio), { feitas: 0, total: 0 });
});

test('todas pendentes é "a_sair"', () => {
  const carro = pedido({ deliveries: [entrega({ seq: 1 }), entrega({ seq: 2 })] });
  assert.equal(situacaoDoCarro(carro), 'a_sair');
});

test('alguma em_rota é "em_rota"', () => {
  const carro = pedido({ deliveries: [entrega({ seq: 1, status: 'em_rota' }), entrega({ seq: 2 })] });
  assert.equal(situacaoDoCarro(carro), 'em_rota');
});

test('alguma no_cliente é "no_cliente", mesmo com outra em_rota', () => {
  const carro = pedido({
    deliveries: [entrega({ seq: 1, status: 'no_cliente' }), entrega({ seq: 2, status: 'em_rota' })],
  });
  assert.equal(situacaoDoCarro(carro), 'no_cliente');
});

test('parte entregue e o resto pendente é "em_rota"', () => {
  const carro = pedido({ deliveries: [entrega({ seq: 1, status: 'entregue' }), entrega({ seq: 2 })] });
  assert.equal(situacaoDoCarro(carro), 'em_rota');
});

test('entregue e recusado juntos é "finalizado"', () => {
  const carro = pedido({
    deliveries: [entrega({ seq: 1, status: 'entregue' }), entrega({ seq: 2, status: 'recusado' })],
  });
  assert.equal(situacaoDoCarro(carro), 'finalizado');
  assert.equal(isFinalizado(carro), true);
});

test('progresso ignora entregas ESC como o card', () => {
  const carro = pedido({
    type: 'CXS',
    deliveries: [
      entrega({ seq: 1, name: 'ESC LOJA 1', status: 'entregue' }),
      entrega({ seq: 2, status: 'entregue' }),
      entrega({ seq: 3 }),
    ],
  });
  assert.deepEqual(progressoDoCarro(carro), { feitas: 1, total: 2 });
});

test('proximaEntrega devolve a primeira não finalizada por seq', () => {
  const carro = pedido({
    deliveries: [
      entrega({ seq: 3, name: 'TERCEIRO' }),
      entrega({ seq: 1, name: 'PRIMEIRO', status: 'entregue' }),
      entrega({ seq: 2, name: 'SEGUNDO' }),
    ],
  });
  assert.equal(proximaEntrega(carro)?.name, 'SEGUNDO');
  assert.equal(carro.deliveries[0].name, 'TERCEIRO', 'não muda a ordem do pedido');
});

test('proximaEntrega é null quando tudo está finalizado', () => {
  const carro = pedido({ deliveries: [entrega({ seq: 1, status: 'recusado' })] });
  assert.equal(proximaEntrega(carro), null);
});
