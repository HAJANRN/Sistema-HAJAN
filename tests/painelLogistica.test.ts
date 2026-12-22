import assert from 'node:assert/strict';
import { test } from 'node:test';
import { montarPainel, pesoDoPeriodo } from '../src/logistica/painel.ts';

const HOJE = '2026-12-22'; // terça

const entrega = (seq: number, name: string, status: string, weightKg: number | null = null) => ({ seq, name, city: 'Natal', status, weightKg });
const pedido = (id: string, deliveryDate: string, deliveries: object[], extra: object = {}) =>
  ({ id, type: 'CXS', number: Number(id), route: 'RED', deliveryDate, totalKg: null, branchInstruction: '1', semInstrucao: false, deliveries, ...extra }) as never;

test('data passada separa atrasada (em rota ou no cliente) de sem atualização (pendente); hoje não atrasa; ESC fica fora', () => {
  const r = montarPainel(
    [
      pedido('2', '2026-12-20', [entrega(1, 'A', 'em_rota'), entrega(2, 'B', 'pendente'), entrega(3, 'C', 'entregue'), entrega(4, 'ESC JBS (1)', 'pendente')]),
      pedido('1', '2026-12-10', [entrega(1, 'D', 'no_cliente')]),
      pedido('3', HOJE, [entrega(1, 'E', 'pendente'), entrega(2, 'F', 'entregue')]),
      pedido('4', '2026-10-01', [entrega(1, 'G', 'em_rota')]), // mais de 30 dias
    ],
    [],
    HOJE,
  );
  assert.deepEqual(r.alertas.atrasadas.map((i) => i.titulo), ['D', 'A']); // mais antigo primeiro
  assert.deepEqual(r.alertas.semAtualizacao.map((i) => i.titulo), ['B']);
  assert.equal(r.hoje.total, 2);
  assert.equal(r.hoje.porStatus.entregue, 1);
});

test('semana vai de segunda a domingo, com os dias que ainda vão chegar', () => {
  const r = montarPainel([pedido('1', '2026-12-27', [entrega(1, 'A', 'pendente')]), pedido('2', '2026-12-28', [entrega(1, 'B', 'pendente')])], [], HOJE);
  assert.deepEqual(r.semana.map((d) => d.dia), ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
  assert.deepEqual(r.semana.map((d) => d.total), [0, 0, 0, 0, 0, 0, 1]);
});

test('sem instrução conta o pedido uma vez, inclusive o que ainda vai entregar; anomalias só as abertas', () => {
  const sem = { semInstrucao: true, branchInstruction: null };
  const r = montarPainel(
    [pedido('7', '2026-12-30', [entrega(1, 'A', 'pendente')], sem), pedido('7', '2026-12-30', [entrega(1, 'A', 'pendente')], sem)],
    [
      { id: 1, nf: '10', cliente: 'X', etapa: 'aviso', criado_em: '2026-12-20T10:00:00Z' },
      { id: 2, nf: '11', cliente: 'Y', etapa: 'encerrada', criado_em: '2026-12-01T10:00:00Z' },
      { id: 3, nf: '12', cliente: 'Z', etapa: 'ce_enviada', criado_em: '2026-12-05T10:00:00Z' },
    ] as never,
    HOJE,
  );
  assert.equal(r.alertas.semInstrucao.length, 1);
  assert.deepEqual(r.alertas.anomalias?.map((i) => i.titulo), ['Z', 'X']);
  assert.equal(montarPainel([], null, HOJE).alertas.anomalias, null); // lista indisponível não é zero
});

test('peso: total do pedido; sem ele, soma das entregas; depois o faturado; sem nenhum, conta como sem peso', () => {
  const r = pesoDoPeriodo([
    pedido('1', HOJE, [entrega(1, 'A', 'pendente', 999)], { totalKg: 1000 }),
    pedido('2', HOJE, [entrega(1, 'A', 'pendente', 200), entrega(2, 'B', 'pendente', 300)]),
    pedido('3', HOJE, [entrega(1, 'A', 'pendente')]),
    pedido('4', HOJE, [entrega(1, 'A', 'pendente')], { totalKg: 0, billing: { kg: 70 } }),
  ]);
  assert.deepEqual(r, { kg: 1570, semPeso: 1 });
});
