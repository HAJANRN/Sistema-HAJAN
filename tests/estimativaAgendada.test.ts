import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'estimativa-'));
process.env.FRIBOI_DB = path.join(dir, 't.db');
process.env.FRIBOI_BACKUP_DIR = path.join(dir, 'b');
const store = await import('../server/base/store.js');
store.initStore();
const { estimateDeliveries } = await import('../server/cargas/estimates.js');

const settings = { speedKmh: 60, stopMinutes: 60 };
const pedido = (agendas: Array<string | null>) => ({
  deliveryDate: '2026-12-10',
  deliveries: [
    { seq: 1, city: 'Natal', uf: 'RN', scheduledAt: agendas[0] },
    { seq: 2, city: 'Mossoró', uf: 'RN', scheduledAt: agendas[1] },
    { seq: 3, city: 'Fortaleza', uf: 'CE', scheduledAt: agendas[2] },
  ],
});
const dia = (eta: string | null) => String(eta).slice(0, 10);

test('agendar uma parada leva as seguintes junto e não marca atraso', () => {
  const r = estimateDeliveries(pedido([null, '2026-12-12', null]), settings);
  assert.deepEqual(r.map((x: { late: boolean }) => x.late), [false, false, false]);
  assert.ok(dia(r[2].eta) >= '2026-12-12');
});

test('chegar depois do agendado marca atraso sem reescrever a data combinada', () => {
  const r = estimateDeliveries(pedido(['2026-12-12', '2026-12-10', null]), settings);
  assert.equal(r[1].late, true);
  assert.equal(r[1].eta, '2026-12-10T08:00');
});

test('primeira parada e paradas sem agendamento nunca ficam em atraso', () => {
  const r = estimateDeliveries(pedido(['2026-12-09', null, null]), settings);
  assert.deepEqual(r.map((x: { late: boolean }) => x.late), [false, false, false]);
});
