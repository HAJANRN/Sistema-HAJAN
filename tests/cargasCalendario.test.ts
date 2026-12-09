import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  agruparPorDia,
  diasDoMes,
  entregasAgendadas,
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

test('entregasAgendadas lista só entregas com scheduledAt, com o dia agendado', () => {
  const carro = pedido({
    id: 'p1',
    number: 10,
    deliveries: [
      entrega({ seq: 1, name: 'LOJA A', city: 'NATAL', scheduledAt: '2026-12-15', status: 'em_rota' }),
      entrega({ seq: 2, name: 'LOJA B' }),
    ],
  });
  const itens = entregasAgendadas([carro]);
  assert.equal(itens.length, 1);
  assert.deepEqual(itens[0], {
    orderId: 'p1',
    orderNumber: 10,
    seq: 1,
    cliente: 'LOJA A',
    cidade: 'NATAL',
    status: 'em_rota',
    dia: '2026-12-15',
  });
});

test('entrega agendada em dia de mês vizinho entra na grade do mês', () => {
  const carro = pedido({ deliveries: [entrega({ scheduledAt: '2027-06-02' })] });
  assert.ok(diasDoMes('2027-05').includes('2027-06-02'));
  const porDia = agruparPorDia(entregasAgendadas([carro]));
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

test('agruparPorDia ordena por número do pedido e seq', () => {
  const a = pedido({
    id: 'a',
    number: 20,
    deliveries: [entrega({ seq: 2, scheduledAt: '2026-12-15' }), entrega({ seq: 1, scheduledAt: '2026-12-15' })],
  });
  const b = pedido({ id: 'b', number: 5, deliveries: [entrega({ seq: 9, scheduledAt: '2026-12-15' })] });
  const lista = agruparPorDia(entregasAgendadas([a, b])).get('2026-12-15') ?? [];
  assert.deepEqual(lista.map((item) => [item.orderNumber, item.seq]), [[5, 9], [20, 1], [20, 2]]);
});
