import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { montarApi } from './helpers.ts';

const api = await montarApi();
after(() => api.fechar());

const { getOrder, updateDelivery } = await import('../server/store.js' as string);

const ID = 'cxs-9700-r0-tst';
const banco = new DatabaseSync(api.db);
// a cópia do banco real pode ser mais antiga que o código: `getOrder` lê esta coluna
try {
  banco.exec('ALTER TABLE notas_drive ADD COLUMN placa_veiculo TEXT');
} catch {
  /* já existe */
}
banco
  .prepare(
    `INSERT INTO orders (id, type, number, revision, route, ship_date, delivery_date, source_file, updated_at)
     VALUES (?, 'CXS', 9700, 'R0', 'TST', '2031-01-01', '2031-01-02', 'planilha.xlsx', '2031-01-01')`,
  )
  .run(ID);
const entrega = banco.prepare('INSERT INTO deliveries (order_id, seq, name, city, uf, weight_kg) VALUES (?, ?, ?, ?, ?, ?)');
entrega.run(ID, 1, 'LOJA UM', 'Natal', 'RN', 100);
entrega.run(ID, 2, 'ESC JBS - Kassius (0)', 'Natal', 'RN', null);
banco.close();

const daEntrega = (seq: number) => getOrder(ID).deliveries.find((d: { seq: number }) => d.seq === seq);

test('a anotação da lista é salva na entrega e volta no pedido', () => {
  assert.ok(updateDelivery(ID, 1, { listNote: '  ligar antes de chegar  ' }, 'ana'));
  assert.equal(daEntrega(1).listNote, 'ligar antes de chegar');
});

test('anotação só com espaços limpa o campo', () => {
  assert.ok(updateDelivery(ID, 1, { listNote: '   ' }, 'ana'));
  assert.equal(daEntrega(1).listNote, null);
});

test('mexer na anotação não altera observação nem status', () => {
  updateDelivery(ID, 1, { observation: 'descarga às 9h' }, 'ana');
  updateDelivery(ID, 1, { listNote: 'doca 2' }, 'ana');
  assert.equal(daEntrega(1).observation, 'descarga às 9h');
  assert.equal(daEntrega(1).status, 'pendente');
});

test('a mudança entra no histórico do pedido', () => {
  updateDelivery(ID, 1, { listNote: 'doca 3' }, 'bia');
  assert.match(String(getOrder(ID).history ?? ''), /anotação da lista "doca 3"/);
});

test('entrega ESC não aceita anotação', () => {
  assert.equal(updateDelivery(ID, 2, { listNote: 'x' }, 'ana'), null);
  assert.equal(daEntrega(2).listNote, null);
});
