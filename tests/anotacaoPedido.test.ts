import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { montarApi } from './helpers.ts';

const api = await montarApi();
after(() => api.fechar());

const { getOrder, updateOrderFields } = await import('../server/base/store.js' as string);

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
banco.prepare('INSERT INTO deliveries (order_id, seq, name, city, uf, weight_kg) VALUES (?, 1, ?, ?, ?, ?)').run(ID, 'LOJA UM', 'Natal', 'RN', 100);
banco.close();

test('a anotação do pedido é salva, aparada, e volta no pedido', () => {
  const salvo = updateOrderFields(ID, { listNote: '  ligar antes de chegar  ' }, 'ana');
  assert.equal(salvo.listNote, 'ligar antes de chegar');
  assert.equal(getOrder(ID).listNote, 'ligar antes de chegar');
});

test('anotação só com espaços limpa o campo', () => {
  assert.ok(updateOrderFields(ID, { listNote: '   ' }, 'ana'));
  assert.equal(getOrder(ID).listNote, null);
});

test('mexer na anotação não altera placas nem instrução', () => {
  updateOrderFields(ID, { plates: 'ABC1D23', branchInstruction: '123456' }, 'ana');
  updateOrderFields(ID, { listNote: 'doca 2' }, 'ana');
  const pedido = getOrder(ID);
  assert.equal(pedido.plates, 'ABC1D23');
  assert.equal(pedido.branchInstruction, '123456');
});

test('a mudança entra no histórico do pedido', () => {
  updateOrderFields(ID, { listNote: 'doca 3' }, 'bia');
  assert.match(String(getOrder(ID).history ?? ''), /Anotação: "doca 2" → "doca 3"/);
});
