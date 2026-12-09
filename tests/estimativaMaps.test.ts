import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

process.env.TZ = 'America/Sao_Paulo';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'estimativa-maps-'));
process.env.FRIBOI_DB = path.join(dir, 't.db');
process.env.FRIBOI_BACKUP_DIR = path.join(dir, 'b');
const store = await import('../server/store.js');
store.initStore();
const { estimateDeliveries, withEstimates } = await import('../server/estimates.js');
const { gravar } = await import('../server/emissorBanco.js');
const { assinaturaDoPedido, prepararPrevisaoMaps } = await import('../server/previsaoMaps.js');

const settings = { speedKmh: 60, stopMinutes: 60 };
type Maps = { saida: string; trechos: number[] };
type Item = { eta: string | null; late: boolean; origemPrevisao: string };
const pedido = (agendas: Array<string | null> = [null, null, null]) => ({
  id: 'm1',
  route: 'ATO',
  deliveryDate: '2026-12-10',
  deliveries: [
    { seq: 1, city: 'Natal', uf: 'RN', scheduledAt: agendas[0] },
    { seq: 2, city: 'Mossoró', uf: 'RN', scheduledAt: agendas[1] },
    { seq: 3, city: 'Fortaleza', uf: 'CE', scheduledAt: agendas[2] },
  ],
});
const calcular = (agendas: Array<string | null>, maps: Maps | null) =>
  estimateDeliveries(pedido(agendas), settings, maps) as Item[];

test('parte da emissão, soma o trecho e espera as 08:00 quando chega cedo', () => {
  const r = calcular([null, null, null], { saida: '2026-12-10T06:00', trechos: [3600, 7200, 3600] });
  assert.deepEqual(r.map((x) => x.eta), ['2026-12-10T08:00', '2026-12-10T11:00', '2026-12-10T13:00']);
  assert.ok(r.every((x) => x.origemPrevisao === 'maps'));
});

test('saída de madrugada espera as 08:00 e chegada depois das 18:00 vai para o dia seguinte', () => {
  const madrugada = calcular([null, null, null], { saida: '2026-12-10T00:30', trechos: [21600, 600, 600] });
  assert.equal(madrugada[0].eta, '2026-12-10T08:00');
  const noite = calcular([null, null, null], { saida: '2026-12-10T08:00', trechos: [37800, 600, 600] });
  assert.equal(noite[0].eta, '2026-12-11T08:00');
});

test('parada agendada continua ancorada e avisa quando o carro chega depois', () => {
  const r = calcular([null, '2026-12-09', null], { saida: '2026-12-10T06:00', trechos: [3600, 7200, 3600] });
  assert.equal(r[1].eta, '2026-12-09T08:00');
  assert.equal(r[1].late, true);
  assert.equal(r[0].late, false);
});

test('tempos de outro tamanho ou ausentes voltam ao cálculo atual', () => {
  const sem = calcular([null, null, null], null);
  const errado = calcular([null, null, null], { saida: '2026-12-10T06:00', trechos: [60] });
  assert.ok(sem.every((x) => x.origemPrevisao === 'estimativa'));
  assert.deepEqual(errado.map((x) => x.eta), sem.map((x) => x.eta));
});

test('withEstimates usa o resultado guardado só quando a assinatura confere', () => {
  const db = gravar();
  prepararPrevisaoMaps(db);
  db.exec('CREATE TABLE IF NOT EXISTS cad_unidades (sigla TEXT, nome TEXT, cidade TEXT, uf TEXT)');
  db.prepare('INSERT INTO cad_unidades VALUES (?, ?, ?, ?)').run('ATO', 'ARAGUAINA', 'ARAGUAINA', 'TO');
  const p = pedido();
  const antes = withEstimates(p, settings).deliveries as Item[];
  assert.ok(antes.every((d) => d.origemPrevisao === 'estimativa'));

  const paradas = p.deliveries.map((d) => ({ cidade: d.city, uf: d.uf }));
  const guardar = (assinatura: string) =>
    db
      .prepare('INSERT OR REPLACE INTO previsao_maps VALUES (?, ?, ?, ?, ?)')
      .run('m1', assinatura, '2026-12-10T06:00', JSON.stringify([3600, 7200, 3600]), '2026-12-09T10:00:00Z');
  guardar('assinatura-de-outras-paradas');
  assert.ok((withEstimates(p, settings).deliveries as Item[]).every((d) => d.origemPrevisao === 'estimativa'));

  guardar(assinaturaDoPedido({ cidade: 'ARAGUAINA', uf: 'TO' }, paradas));
  const depois = withEstimates(p, settings).deliveries as Item[];
  assert.deepEqual(depois.map((d) => d.eta), ['2026-12-10T08:00', '2026-12-10T11:00', '2026-12-10T13:00']);
  assert.ok(depois.every((d) => d.origemPrevisao === 'maps'));
});
