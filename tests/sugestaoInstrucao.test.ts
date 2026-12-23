import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sugestao-'));
process.env.FRIBOI_DB = path.join(dir, 't.db');
process.env.FRIBOI_BACKUP_DIR = path.join(dir, 'b');
const store = await import('../server/base/store.js' as string);
const { sugerirInstrucoes } = await import('../server/emissor/sugestaoInstrucao.js' as string);
store.initStore();

const casar = (nomes: string[], pool: string[]) => nomes.filter((n) => pool.includes(n));
const pedido = (id: string, extra = {}) => ({
  id, type: 'CXS', number: 3500, route: 'ITB', ship_date: '2026-11-20', delivery_date: '2026-11-24', branch_instruction: null, ...extra,
});
const nota = (inst: string, destinatario: string, emissao = '2026-11-21T10:00:00-03:00', placa = 'ABC1D23') => ({
  inst_filial: inst, destinatario, emissao, placa_veiculo: placa,
});
const nomes = new Map([['a', ['LOJA A', 'LOJA B', 'ESC JBS']]]);
const sugerir = (pedidos: object[], notas: object[], usadas = new Set<string>()) => sugerirInstrucoes(pedidos, nomes, notas, casar, usadas);

test('sugere a instrução cujas notas têm os clientes do pedido, a melhor primeiro', () => {
  const r = sugerir([pedido('a')], [nota('700001', 'LOJA A'), nota('700002', 'LOJA A'), nota('700002', 'LOJA B')]);
  assert.deepEqual(r.get('a'), [
    { instFilial: '700.002', clientes: ['LOJA A', 'LOJA B'], emissao: '2026-11-21', placa: 'ABC1D23' },
    { instFilial: '700.001', clientes: ['LOJA A'], emissao: '2026-11-21', placa: 'ABC1D23' },
  ]);
});

test('não sugere instrução já usada, longe na data ou de outros clientes', () => {
  const notas = [nota('700001', 'LOJA A'), nota('700002', 'LOJA A', '2026-10-01'), nota('700003', 'OUTRA')];
  assert.deepEqual(sugerir([pedido('a')], notas, new Set(['700.001'])).get('a'), []);
});

test('só entra caixaria sem instrução com embarque a partir de 15/11', () => {
  const r = sugerir(
    [pedido('antes', { ship_date: '2026-11-14' }), pedido('tem', { number: 3501, branch_instruction: '1.000' }), pedido('osso', { type: 'PCS' })],
    [],
  );
  assert.equal(r.size, 0);
  // revisão sem instrução não conta quando outra revisão do mesmo pedido já tem
  assert.equal(sugerir([pedido('r0'), pedido('r1', { branch_instruction: '1.000' })], []).size, 0);
});

test('o pedido sai do banco marcado como sem instrução, com a sugestão', () => {
  const db = new DatabaseSync(process.env.FRIBOI_DB!);
  db.exec('CREATE TABLE IF NOT EXISTS notas_drive (inst_filial TEXT, destinatario TEXT, emissao TEXT, placa_veiculo TEXT, situacao TEXT)');
  const hoje = new Date().toISOString().slice(0, 10);
  db.prepare("INSERT INTO orders (id, type, number, revision, route, ship_date, delivery_date, updated_at) VALUES ('x', 'CXS', 3600, 'R0', 'ITB', ?, ?, 'x')").run(hoje, hoje);
  db.prepare("INSERT INTO deliveries (order_id, seq, name) VALUES ('x', 1, 'MERCADO CENTRAL')").run();
  db.prepare('INSERT INTO notas_drive VALUES (?, ?, ?, ?, NULL)').run('700009', 'MERCADO CENTRAL', hoje, 'ABC1D23');
  const antes = store.getOrder('x');
  assert.equal(antes.semInstrucao, true);
  assert.equal(antes.instrucaoSugerida[0].instFilial, '700.009');
  assert.equal(store.listOrders().find((o: { id: string }) => o.id === 'x').semInstrucao, true);
  db.prepare("UPDATE orders SET branch_instruction = '700.009', branch_instruction_auto = 0 WHERE id = 'x'").run();
  assert.equal(store.getOrder('x').semInstrucao, false);
  db.close();
});
