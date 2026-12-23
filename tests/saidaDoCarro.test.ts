import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.TZ = 'America/Sao_Paulo';
const { saidaDoCarro } = await import('../server/cargas/saidaDoCarro.js');

const nota = (emissao: string | null, situacao: string | null = 'autorizada') => ({ emissao, situacao });
const pedido = { shipDate: '2026-12-02', deliveryDate: '2026-12-05' };

test('usa a menor emissão e formata na hora local do Brasil', () => {
  const notas = [nota('2026-12-02T09:00:00-04:00'), nota('2026-12-02T00:25:35-04:00')];
  assert.equal(saidaDoCarro(notas, pedido), '2026-12-02T01:25');
});

test('ignora nota cancelada e nota distante do embarque e da entrega', () => {
  const notas = [nota('2026-12-02T00:00:00-03:00', 'cancelada'), nota('2026-11-20T10:00:00-03:00'), nota('2026-12-02T14:30:00-03:00')];
  assert.equal(saidaDoCarro(notas, pedido), '2026-12-02T14:30');
});

test('sem nota válida, sem emissão ou sem datas do pedido, não há saída', () => {
  assert.equal(saidaDoCarro([], pedido), null);
  assert.equal(saidaDoCarro([nota('2026-12-02T00:00:00-03:00', 'cancelada')], pedido), null);
  assert.equal(saidaDoCarro([nota(null), nota('não é data')], pedido), null);
  assert.equal(saidaDoCarro([nota('2026-12-02T10:00:00-03:00')], { shipDate: null, deliveryDate: null }), null);
});
