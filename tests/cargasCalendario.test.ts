import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  agruparPorDia,
  diasDoMes,
  entregasPrevistas,
  mesVizinho,
  semAgendamento,
  alvoDoArraste,
  pendentesDoMes,
  diaInicial,
  resumoDoDia,
  rotuloDoDia,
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
    deliveries: [entrega({ seq: 1, name: 'LOJA A', city: 'NATAL', eta: '2026-12-16T09:30', status: 'em_rota' })],
  });
  assert.deepEqual(entregasPrevistas([carro]), [
    { orderId: 'p1', orderNumber: 10, seq: 1, cliente: 'LOJA A', cidade: 'NATAL', status: 'em_rota', tipo: 'CXS', agendavel: false, movel: true, agendado: false, atrasado: false, viaMaps: false, dia: '2026-12-16', hora: '09:30' },
  ]);
});

test('sem previsão usa o agendamento, sem hora; sem nenhum dos dois fica de fora', () => {
  const carro = pedido({
    deliveries: [
      entrega({ seq: 1, name: 'AGENDADA', scheduledAt: '2026-12-15' }),
      entrega({ seq: 2, name: 'SUPERSHOW SEM DATA' }),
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

test('semAgendamento só traz clientes da lista, não ESC e não finalizada', () => {
  const caixaria = pedido({
    id: 'cxs',
    number: 1,
    type: 'CXS',
    deliveryDate: '2026-12-10',
    deliveries: [
      entrega({ seq: 1, name: 'SUPERSHOW ATACADISTA' }),
      entrega({ seq: 2, name: 'ESC LOJA 2' }),
      entrega({ seq: 3, name: 'MIRASSOL ATACADO', status: 'recusado' }),
      entrega({ seq: 4, name: 'MIRASSOL ATACADO', status: 'entregue' }),
      entrega({ seq: 5, name: 'MIRASSOL ATACADO', scheduledAt: '2026-12-12' }),
    ],
  });
  const comOsso = pedido({ id: 'pcs', number: 2, type: 'PCS', deliveries: [entrega({ name: 'SUPERSHOW ATACADISTA' })] });
  const itens = semAgendamento([caixaria, comOsso]);
  assert.deepEqual(itens.map((item) => item.cliente), ['SUPERSHOW ATACADISTA']);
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
  const dentro = pedido({ id: 'a', number: 1, deliveryDate: '2026-12-10', deliveries: [entrega({ name: 'SUPERSHOW DENTRO' })] });
  const antigo = pedido({ id: 'b', number: 2, deliveryDate: '2026-08-18', deliveries: [entrega({ name: 'SUPERSHOW ANTIGO' })] });
  const semData = pedido({ id: 'c', number: 3, deliveryDate: null, deliveries: [entrega({ name: 'SUPERSHOW SEM DATA' })] });
  const periodo = { de: '2026-11-30', ate: '2027-01-03' };
  assert.deepEqual(semAgendamento([dentro, antigo, semData], periodo).map((item) => item.cliente), ['SUPERSHOW DENTRO']);
  assert.equal(semAgendamento([dentro, antigo, semData]).length, 3, 'sem período traz tudo, como antes');
});

test('entrega agendada fica no dia do agendamento e não usa a hora de uma previsão velha', () => {
  const p = pedido({
    deliveries: [
      entrega({ seq: 1, name: 'SUPERSHOW ATACADISTA', scheduledAt: '2026-12-12', eta: '2026-12-10T09:15' }),
      entrega({ seq: 2, name: 'MIRASSOL ATACADO', scheduledAt: '2026-12-11', eta: '2026-12-11T10:30' }),
    ],
  });
  const [velha, atual] = entregasPrevistas([p]);
  assert.equal(velha.dia, '2026-12-12');
  assert.equal(velha.hora, null);
  assert.equal(velha.agendado, true);
  assert.equal(atual.hora, '10:30');
});

test('semAgendamento inclui charque e SPG da lista e exclui cliente comum e ESC', () => {
  const chq = pedido({ id: 'c', type: 'CHQ', deliveries: [entrega({ name: 'SUPERSHOW ATACADISTA' })] });
  const spg = pedido({ id: 's', type: 'SPG', deliveries: [entrega({ name: 'SUPERSHOW ATACADISTA' })] });
  const comum = pedido({ id: 'x', deliveries: [entrega({ name: 'CLIENTE QUALQUER' }), entrega({ seq: 2, name: 'ESC LOJA' })] });
  assert.deepEqual(semAgendamento([chq, spg, comum]).map((i) => i.orderId), ['c', 's']);
});

test('agendavel e atrasado vêm da lista, do status e do aviso do servidor', () => {
  const p = pedido({
    deliveries: [
      entrega({ seq: 1, name: 'SUPERSHOW ATACADISTA', eta: '2026-12-10T08:00', late: true }),
      entrega({ seq: 2, name: 'SUPERSHOW ATACADISTA', status: 'entregue', eta: '2026-12-10T09:00' }),
      entrega({ seq: 3, name: 'CLIENTE QUALQUER', eta: '2026-12-10T10:00' }),
    ],
  });
  const [a, b, c] = entregasPrevistas([p]);
  assert.deepEqual([a.agendavel, a.atrasado], [true, true]);
  assert.deepEqual([b.agendavel, b.atrasado], [false, false]);
  assert.deepEqual([c.agendavel, c.atrasado], [false, false]);
});

test('alvoDoArraste serve a qualquer entrega não finalizada, para acompanhar onde o carro está', () => {
  const p = pedido({
    deliveries: [entrega({ seq: 1, name: 'SUPERSHOW ATACADISTA', eta: '2026-12-10T08:00' }), entrega({ seq: 2, name: 'CLIENTE QUALQUER', eta: '2026-12-10T09:00' })],
  });
  const [lista, comum] = entregasPrevistas([p]);
  assert.equal(alvoDoArraste(lista, '2026-12-14'), '2026-12-14');
  assert.equal(alvoDoArraste(lista, '2026-12-10'), '2026-12-10');
  assert.equal(alvoDoArraste(comum, '2026-12-14'), '2026-12-14');
});

test('viaMaps marca a entrega cuja previsão veio do Google Maps', () => {
  const p = pedido({
    deliveries: [
      entrega({ seq: 1, eta: '2026-12-10T08:00', origemPrevisao: 'maps' }),
      entrega({ seq: 2, eta: '2026-12-10T09:00', origemPrevisao: 'estimativa' }),
      entrega({ seq: 3, eta: '2026-12-10T10:00' }),
    ],
  });
  assert.deepEqual(entregasPrevistas([p]).map((item) => item.viaMaps), [true, false, false]);
});

test('resumoDoDia conta total, concluídas, a agendar e atrasadas', () => {
  const p = pedido({
    deliveries: [
      entrega({ seq: 1, name: 'SUPERSHOW ATACADISTA', eta: '2026-12-10T08:00' }),
      entrega({ seq: 2, name: 'MIRASSOL ATACADO', eta: '2026-12-10T09:00', scheduledAt: '2026-12-10', late: true }),
      entrega({ seq: 3, name: 'CLIENTE QUALQUER', eta: '2026-12-10T10:00', status: 'entregue' }),
      entrega({ seq: 4, name: 'CLIENTE QUALQUER', eta: '2026-12-10T11:00', status: 'recusado' }),
    ],
  });
  assert.deepEqual(resumoDoDia(entregasPrevistas([p])), { total: 4, concluidas: 2, aAgendar: 1, atrasadas: 1 });
  assert.deepEqual(resumoDoDia([]), { total: 0, concluidas: 0, aAgendar: 0, atrasadas: 0 });
});

test('diaInicial: hoje se for do mês; senão o primeiro dia com entregas; senão o dia 1', () => {
  const p = pedido({ deliveries: [entrega({ eta: '2027-02-09T08:00' }), entrega({ seq: 2, eta: '2027-02-03T08:00' })] });
  const porDia = agruparPorDia(entregasPrevistas([p]));
  assert.equal(diaInicial('2026-12', '2026-12-09', porDia), '2026-12-09');
  assert.equal(diaInicial('2027-02', '2026-12-09', porDia), '2027-02-03');
  assert.equal(diaInicial('2027-03', '2026-12-09', porDia), '2027-03-01');
});

test('rotuloDoDia escreve o dia da semana e a data por extenso', () => {
  assert.equal(rotuloDoDia('2026-12-09'), 'Quarta, 9 de dezembro');
  assert.equal(rotuloDoDia('2026-12-12'), 'Sábado, 12 de dezembro');
});

test('soltar no mesmo dia confirma a data de quem ainda não tem agendamento, mas não regrava quem já tem', () => {
  const p = pedido({
    deliveries: [
      entrega({ seq: 1, name: 'SUPERSHOW ATACADISTA', eta: '2026-12-10T08:00' }),
      entrega({ seq: 2, name: 'MIRASSOL ATACADO', eta: '2026-12-10T09:00', scheduledAt: '2026-12-10' }),
    ],
  });
  const [semData, comData] = entregasPrevistas([p]);
  assert.equal(alvoDoArraste(semData, '2026-12-10'), '2026-12-10');
  assert.equal(alvoDoArraste(comData, '2026-12-10'), null);
});

test('pendentesDoMes usa a mesma base da grade: o que a grade marca, mais quem não tem previsão', () => {
  const dias = diasDoMes('2026-12');
  const p = pedido({
    deliveryDate: '2026-12-10',
    deliveries: [
      entrega({ seq: 1, name: 'SUPERSHOW ATACADISTA', eta: '2026-12-12T08:00' }),
      entrega({ seq: 2, name: 'MIRASSOL ATACADO', eta: '2026-12-10T09:00', scheduledAt: '2026-12-10' }),
      entrega({ seq: 3, name: 'SUPERCOP ATACADO', eta: null }),
      entrega({ seq: 4, name: 'CLIENTE QUALQUER', eta: '2026-12-10T10:00' }),
    ],
  });
  const porDia = agruparPorDia(entregasPrevistas([p]));
  const itens = pendentesDoMes([p], dias, porDia);
  assert.deepEqual(itens.map((item) => [item.seq, item.dia]), [[1, '2026-12-12'], [3, '2026-12-10']]);
  const pontosDaGrade = dias.reduce((soma, dia) => soma + (porDia.get(dia) ?? []).filter((item) => item.agendavel && !item.agendado).length, 0);
  assert.equal(pontosDaGrade, 1);
});

test('entrega finalizada não pode ser arrastada, nem de cliente que exige agendamento', () => {
  const p = pedido({
    deliveries: [
      entrega({ seq: 1, name: 'SUPERSHOW ATACADISTA', eta: '2026-12-10T08:00', status: 'entregue' }),
      entrega({ seq: 2, name: 'CLIENTE QUALQUER', eta: '2026-12-10T09:00', status: 'recusado' }),
    ],
  });
  for (const item of entregasPrevistas([p])) {
    assert.equal(item.movel, false);
    assert.equal(alvoDoArraste(item, '2026-12-14'), null);
  }
});
