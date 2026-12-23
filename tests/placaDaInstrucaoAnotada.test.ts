import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'placa-inst-'));
process.env.FRIBOI_DB = path.join(dir, 't.db');
process.env.FRIBOI_BACKUP_DIR = path.join(dir, 'b');
const store = await import('../server/base/store.js' as string);
const { prepararTabelas } = await import('../server/faturamento/driveNotas.js' as string);
store.initStore();

const hoje = new Date().toISOString().slice(0, 10);

function nota(db: DatabaseSync, numero: string, destinatario: string, instFilial: string, placa: string, situacao = 'autorizada') {
  db.prepare(
    `INSERT INTO notas_drive (chave, numero, inst_filial, destinatario, placa_veiculo, emissao, situacao, atualizado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'x')`,
  ).run(`chave-${numero}`, numero, instFilial, destinatario, placa, `${hoje}T10:00:00-03:00`, situacao);
}
function pedido(db: DatabaseSync, id: string, numero: string, extra = '', valores: unknown[] = []) {
  db.prepare(
    `INSERT INTO orders (id, type, number, revision, route, ship_date, total_kg, updated_at${extra ? `, ${extra.split('|')[0]}` : ''})
     VALUES (?, 'CXS', ?, 'R0', 'MRB', ?, 12000, 'x'${extra ? `, ${extra.split('|')[1]}` : ''})`,
  ).run(id, numero, hoje, ...valores);
}

test('instrução confirmada à mão leva a placa das notas dela, mesmo com cliente a mais nas notas', () => {
  const db = new DatabaseSync(process.env.FRIBOI_DB!);
  prepararTabelas(db);
  // as notas da instrução têm um cliente (cliente de teste) que não está no pedido: o automático não liga sozinho
  nota(db, '1', 'CLIENTE FORA DO PEDIDO LTDA', '500123', 'TST1A23');
  nota(db, '2', 'CLIENTE DO PEDIDO LTDA', '500123', 'TST1A23');
  nota(db, '3', 'CLIENTE DO PEDIDO LTDA', '500123', 'TST1A23', 'cancelada');
  pedido(db, 'p1', '3700', 'branch_instruction, branch_instruction_auto|?, 0', ['500.123']);

  store.refreshAutoFields();

  assert.equal(store.getOrder('p1').branchInstruction, '500.123');
  assert.equal(store.getOrder('p1').plates, 'TST1A23');
  db.close();
});

test('placa digitada à mão não é trocada pela das notas', () => {
  const db = new DatabaseSync(process.env.FRIBOI_DB!);
  nota(db, '10', 'CLIENTE X LTDA', '777001', 'AAA1A11');
  pedido(db, 'p2', '3900', 'branch_instruction, branch_instruction_auto, plates, plates_auto|?, 0, ?, 0', ['777.001', 'MANUAL9']);

  store.refreshAutoFields();

  assert.equal(store.getOrder('p2').plates, 'MANUAL9');
  db.close();
});

test('instrução sem nota nenhuma não inventa placa', () => {
  const db = new DatabaseSync(process.env.FRIBOI_DB!);
  pedido(db, 'p3', '3901', 'branch_instruction, branch_instruction_auto|?, 0', ['888.002']);

  store.refreshAutoFields();

  assert.equal(store.getOrder('p3').plates, null);
  db.close();
});

test('a placa vinda da instrução anotada some se a instrução for apagada', () => {
  const db = new DatabaseSync(process.env.FRIBOI_DB!);
  db.prepare("UPDATE orders SET branch_instruction = NULL WHERE id = 'p1'").run();

  store.refreshAutoFields();

  assert.equal(store.getOrder('p1').plates, null);
  db.close();
});

test('a placa da nota fiscal vale mais que a do relatório de faturamento', () => {
  const db = new DatabaseSync(process.env.FRIBOI_DB!);
  nota(db, '20', 'CLIENTE Y LTDA', '444001', 'NOT1A11');
  pedido(db, 'p4', '3902');
  db.prepare("INSERT INTO billing (order_id, source_file, data, data_date, updated_at) VALUES ('p4', 'f.xlsx', ?, NULL, 'x')").run(
    JSON.stringify({ instructionCode: '444001', plates: ['REL2B22'], invoices: [], clients: [], cities: [], erpOrders: [] }),
  );

  store.refreshAutoFields();

  assert.equal(store.getOrder('p4').plates, 'NOT1A11');
  db.close();
});
