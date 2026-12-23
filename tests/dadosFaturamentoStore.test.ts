import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dadosfat-'));
process.env.FRIBOI_DB = path.join(dir, 't.db');
process.env.FRIBOI_BACKUP_DIR = path.join(dir, 'b');
const store = await import('../server/base/store.js');
store.initStore();

const gravar = (id: string, revision: string) =>
  store.upsertOrder(
    { id, type: 'PCS', number: 77, revision, route: 'AAA', shipDate: '2026-12-20', deliveryDate: '2026-12-21', deliveries: [] },
    { file: `${id}.xlsx`, mtime: 1 },
  );

test('anota quando os dados foram pedidos, avisa os navegadores e vale para a revisão seguinte', () => {
  gravar('pcs-77', 'A');
  assert.equal(store.getOrder('pcs-77').dadosFaturamentoEm, null);
  const antes = store.revisionNow();

  const atualizado = store.marcarDadosFaturamento('pcs-77', 'fulana');

  assert.ok(atualizado.dadosFaturamentoEm);
  assert.ok(store.revisionNow() > antes);
  gravar('pcs-77-r1', 'R1');
  const lista = store.listOrders();
  assert.equal(lista.find((o: { id: string }) => o.id === 'pcs-77-r1').dadosFaturamentoEm, atualizado.dadosFaturamentoEm);
});

test('pedido que não existe não é anotado', () => {
  assert.equal(store.marcarDadosFaturamento('nao-existe', 'fulana'), null);
});
