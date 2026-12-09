import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  agruparPorDia,
  diasDoMes,
  entregasPrevistas,
  mesVizinho,
  semAgendamento,
} from '../src/cargas/calendario.ts';
import { entrega, pedido } from './fixturasCargas.ts';

test('fevereiro de 2027 ocupa 28 dias, de 2027-02-01 a 2027-02-28', () => {
  const dias = diasDoMes('2027-02');
  assert.equal(dias.length, 28);
  assert.equal(dias[0], '2027-02-01');
  assert.equal(dias[27], '2027-02-28');
});

test('maio de 2027 ocupa 42 dias, de 2027-04-26 a 2027-06-06', () => {
  const dias = diasDoMes('2027-05');
  assert.equal(dias.length, 42);
  assert.equal(dias[0], '2027-04-26');
  assert.equal(dias[41], '2027-06-06');
});

test('mesVizinho passa de um ano para o outro nos dois sentidos', () => {
  assert.equal(mesVizinho('2026-12', 1), '2027-01');
  assert.equal(mesVizinho('2027-01', -1), '2026-12');
  assert.equal(mesVizinho('2026-12', 0), '2026-12');
});

test('entregasPrevistas usa o dia e a hora da previsão de chegada', () => {
  const carro = pedido({
    id: 'p1',
    number: 10,
    deliveries: [entrega({ seq: 1, name: 'LOJA A', city: 'NATAL', eta: '2026-12-16T09:30', scheduledAt: '2026-12-15', status: 'em_rota' })],
  });
  assert.deepEqual(entregasPrevistas([carro]), [
    { orderId: 'p1', orderNumber: 10, seq: 1, cliente: 'LOJA A', cidade: 'NATAL', status: 'em_rota', dia: '2026-12-16', hora: '09:30' },
  ]);
});

test('sem previsão usa o agendamento, sem hora; sem nenhum dos dois fica de fora', () => {
  const carro = pedido({
    deliveries: [
      entrega({ seq: 1, name: 'AGENDADA', scheduledAt: '2026-12-15' }),
      entrega({ seq: 2, name: 'SEM DATA' }),
    ],
  });
  const itens = entregasPrevistas([carro]);
  assert.deepEqual(itens.map((item) => [item.cliente, item.dia, item.hora]), [['AGENDADA', '2026-12-15', null]]);
});

test('entrega agendada em dia de mês vizinho entra na grade do mês', () => {
  const carro = pedido({ deliveries: [entrega({ eta: '2027-06-02T11:00' })] });
  assert.ok(diasDoMes('2027-05').includes('2027-06-02'));
  const porDia = agruparPorDia(entregasPrevistas([carro]));
  assert.equal(porDia.get('2027-06-02')?.length, 1);
});

test('semAgendamento só traz caixaria, não ESC e não finalizada', () => {
  const caixaria = pedido({
    id: 'cxs',
    number: 1,
    type: 'CXS',
    deliveryDate: '2026-12-10',
    deliveries: [
      entrega({ seq: 1, name: 'PENDENTE SEM DATA' }),
      entrega({ seq: 2, name: 'ESC LOJA 2' }),
      entrega({ seq: 3, name: 'RECUSADO', status: 'recusado' }),
      entrega({ seq: 4, name: 'ENTREGUE', status: 'entregue' }),
      entrega({ seq: 5, name: 'JÁ AGENDADO', scheduledAt: '2026-12-12' }),
    ],
  });
  const comOsso = pedido({ id: 'pcs', number: 2, type: 'PCS', deliveries: [entrega({ name: 'OSSO SEM DATA' })] });
  const itens = semAgendamento([caixaria, comOsso]);
  assert.deepEqual(itens.map((item) => item.cliente), ['PENDENTE SEM DATA']);
  assert.equal(itens[0].dia, '2026-12-10', 'mostra a data de entrega prevista do pedido');
});

test('agruparPorDia ordena por hora de chegada; sem hora vai depois; empate por pedido e seq', () => {
  const a = pedido({
    id: 'a',
    number: 20,
    deliveries: [
      entrega({ seq: 2, eta: '2026-12-15T10:00' }),
      entrega({ seq: 1, eta: '2026-12-15T10:00' }),
      entrega({ seq: 3, scheduledAt: '2026-12-15' }),
    ],
  });
  const b = pedido({ id: 'b', number: 5, deliveries: [entrega({ seq: 9, eta: '2026-12-15T14:30' })] });
  const c = pedido({ id: 'c', number: 7, deliveries: [entrega({ seq: 4, eta: '2026-12-15T08:15' })] });
  const lista = agruparPorDia(entregasPrevistas([a, b, c])).get('2026-12-15') ?? [];
  assert.deepEqual(
    lista.map((item) => [item.orderNumber, item.seq]),
    [[7, 4], [20, 1], [20, 2], [5, 9], [20, 3]],
  );
});

test('semAgendamento com período só traz entregas de pedidos com data dentro dele', () => {
  const dentro = pedido({ id: 'a', number: 1, deliveryDate: '2026-12-10', deliveries: [entrega({ name: 'DENTRO' })] });
  const antigo = pedido({ id: 'b', number: 2, deliveryDate: '2026-08-18', deliveries: [entrega({ name: 'ANTIGO' })] });
  const semData = pedido({ id: 'c', number: 3, deliveryDate: null, deliveries: [entrega({ name: 'SEM DATA' })] });
  const periodo = { de: '2026-11-30', ate: '2027-01-03' };
  assert.deepEqual(semAgendamento([dentro, antigo, semData], periodo).map((item) => item.cliente), ['DENTRO']);
  assert.equal(semAgendamento([dentro, antigo, semData]).length, 3, 'sem período traz tudo, como antes');
});
