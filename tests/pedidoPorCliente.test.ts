import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { alvosDoStatus, clientesDaCarga, notasPorProduto, proximasEmRota, statusAoDesfazer, statusAtivo, statusDoCliente } from '../src/cargas/porCliente.ts';
import type { Delivery, DeliveryStatus } from '../src/types.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'porcliente-'));
process.env.FRIBOI_DB = path.join(dir, 't.db');
process.env.FRIBOI_BACKUP_DIR = path.join(dir, 'b');
const store = await import('../server/base/store.js');
store.initStore();
const { estimateDeliveries } = await import('../server/cargas/estimates.js');

const NOMES = ['SUPERCOP', 'AGIL', 'AGIL', 'SUPERCOP', 'RODRIGUES'];
const linhas = (status: DeliveryStatus[] = []) =>
  NOMES.map((name, i) => ({ seq: i + 1, name, city: name === 'AGIL' ? 'Macaíba' : 'Natal', uf: 'RN', status: status[i] ?? 'pendente' }) as unknown as Delivery);
const seqs = (g: Delivery[][]) => g.map((l) => l.map((d) => d.seq));
const marcar = (antes: Delivery[], alvos: number[], status: DeliveryStatus) =>
  antes.map((d) => (alvos.includes(d.seq) ? { ...d, status } : d));
const spg = { type: 'SPG' } as const;

test('um bloco por cliente, na ordem da primeira entrega', () => {
  assert.deepEqual(seqs(clientesDaCarga(linhas())), [[1, 4], [2, 3], [5]]);
});

test('concluir o primeiro cliente põe em rota só as linhas do segundo', () => {
  const antes = linhas(['em_rota', 'pendente', 'pendente', 'em_rota']);
  assert.deepEqual(proximasEmRota(spg, antes, marcar(antes, [1, 4], 'entregue'), [1, 4]), [2, 3]);
});

test('recusa parcial não avança; o Entregue depois avança uma vez e mantém a recusa', () => {
  const antes = linhas(['em_rota', 'pendente', 'pendente', 'em_rota']);
  const recusada = marcar(antes, [1], 'recusado');
  assert.deepEqual(proximasEmRota(spg, antes, recusada, [1]), []);
  const cliente = clientesDaCarga(recusada)[0];
  assert.deepEqual(alvosDoStatus(cliente, 'entregue').map((d) => d.seq), [4]);
  const entregue = marcar(recusada, [4], 'entregue');
  assert.equal(statusAtivo(clientesDaCarga(entregue)[0], 'entregue'), true);
  assert.equal(statusDoCliente(clientesDaCarga(entregue)[0]), 'entregue');
  assert.deepEqual(proximasEmRota(spg, recusada, entregue, [4]), [2, 3]);
});

test('a previsão é uma só por cliente e o agendamento de uma linha vale para as duas', () => {
  const carga = linhas().map((d) => (d.seq === 3 ? { ...d, scheduledAt: '2026-12-12' } : d));
  const r = estimateDeliveries({ type: 'SPG', deliveryDate: '2026-12-10', deliveries: carga }, { speedKmh: 60, stopMinutes: 60 });
  const eta = new Map(r.map((x: { seq: number; eta: string }) => [x.seq, x.eta]));
  assert.equal(eta.get(1), eta.get(4));
  assert.equal(eta.get(2), eta.get(3));
  assert.equal(String(eta.get(2)).slice(0, 10), '2026-12-12');
});

test('no servidor o "em rota" automático também anda de cliente em cliente', () => {
  store.upsertOrder(
    {
      id: 'cxs-1', type: 'SPG', number: 1, revision: '', route: 'AAA', shipDate: '2026-12-09', deliveryDate: '2026-12-10',
      deliveries: NOMES.map((name, i) => ({ seq: i + 1, name, city: 'Natal', uf: 'RN' })),
    },
    { file: 'cxs-1.xlsx', mtime: 1 },
  );
  const status = () => store.getOrder('cxs-1').deliveries.map((d: Delivery) => d.status);

  store.updateDelivery('cxs-1', 1, { status: 'entregue' });
  assert.deepEqual(status(), ['entregue', 'pendente', 'pendente', 'pendente', 'pendente']);

  store.updateDelivery('cxs-1', 4, { status: 'entregue' });
  assert.deepEqual(status(), ['entregue', 'em_rota', 'em_rota', 'entregue', 'pendente']);
});

test('com o mesmo produto em duas linhas, cada uma fica com a sua nota', () => {
  const nota = (number: string) => ({ number, series: '1', items: [{ code: '151' }] }) as any;
  const duas = linhas().filter((d) => d.name === 'SUPERCOP').map((d) => ({ ...d, products: [{ code: '151', name: 'Fígado' }] }) as Delivery);
  const numeros = (porLinha: Record<number, string[]>) =>
    notasPorProduto(duas, (d) => (porLinha[d.seq] ?? []).map(nota)).map((ns) => ns.map((n) => n.number));
  assert.deepEqual(numeros({ 1: ['A'], 4: ['B'] }), [['A'], ['B']]);
  assert.deepEqual(numeros({ 1: ['A'] }), [['A'], ['A']]);
});

test('desfazer a recusa de um produto volta ao ponto dos outros', () => {
  const cliente = clientesDaCarga(linhas(['recusado', 'pendente', 'pendente', 'em_rota']))[0];
  assert.equal(statusAoDesfazer(cliente), 'em_rota');
  assert.equal(statusAoDesfazer(cliente.slice(0, 1)), 'pendente');
});

test('a distância pedida segue a rota por cliente', () => {
  const ordem = store.deliveryLegs().filter((l: { order_id: string }) => l.order_id === 'cxs-1').map((l: { seq: number }) => l.seq);
  assert.deepEqual(ordem, [1, 4, 2, 3, 5]);
});
