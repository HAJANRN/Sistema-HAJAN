import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-fat-'));
const pasta = path.join(dir, 'faturamento');
process.env.FRIBOI_DB = path.join(dir, 'hajan.db');
process.env.FRIBOI_DATA_DIR = dir;
process.env.FRIBOI_FATURAMENTO_DIRS = pasta;

const store = await import('../server/base/store.js');
const { syncBilling } = await import('../server/faturamento/billing.js');
store.initStore();

const arquivo = path.join(pasta, 'FATURAMENTO TESTE.xlsx');
const banco = new DatabaseSync(process.env.FRIBOI_DB);
banco.exec(`INSERT INTO orders (id, type, number, revision, route, updated_at)
  VALUES ('p1', 'CXS', '1', '0', 'R', '2026-01-01')`);
banco.prepare(`INSERT INTO billing (order_id, source_file, data, data_date, updated_at)
  VALUES ('p1', ?, '{}', '2026-01-01', '2026-01-01')`).run(path.basename(arquivo));
store.recordFile({ path: arquivo, kind: 'faturamento', mtime: 1, size: 1 });

const linhas = () => (banco.prepare('SELECT COUNT(*) AS n FROM billing').get() as { n: number }).n;

after(() => banco.close());

test('pasta do faturamento fora do ar não apaga o faturamento dos pedidos', async () => {
  await syncBilling();

  assert.equal(linhas(), 1);
});

test('arquivo removido de uma pasta acessível tira o faturamento', async () => {
  fs.mkdirSync(pasta);

  await syncBilling();

  assert.equal(linhas(), 0);
});
