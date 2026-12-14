import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { montarApi } from './helpers.ts';
import { montarPdf, paginaPedido, pedidoNosso } from './jbsPdf.ts';

const api = await montarApi();
after(() => api.fechar());

test('o próximo número da instrução fechada não repete um que já está em Cargas', async () => {
  const hoje = new Date().toLocaleDateString('sv-SE');
  const db = new DatabaseSync(api.db);
  db.prepare(
    `INSERT INTO orders (id, type, number, revision, route, ship_date, delivery_date, source_file, updated_at)
     VALUES ('cxs-9001-r0-mrb', 'CXS', 9001, 'R0', 'MRB', ?, ?, 'planilha.xlsx', ?)`,
  ).run(hoje, hoje, new Date().toISOString());
  db.close();
  const resposta = await fetch(`${api.url}/api/emissor/jbs/instrucao`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf' },
    body: new Uint8Array(montarPdf([paginaPedido(pedidoNosso)])),
  });
  assert.equal(resposta.status, 200);
  const { montadas } = await resposta.json();
  assert.equal(montadas[0].numero, '9002');
});
