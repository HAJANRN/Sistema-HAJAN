import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import XLSX from 'xlsx';
import { montarApi } from './helpers.ts';

const api = await montarApi();
after(() => api.fechar());

const cargas = await import('../server/gestaoCargas.js' as string);
const doPedido = await import('../server/cargaDoPedido.js' as string);
const banco = await import('../server/emissorBanco.js' as string);
const { ingestFile } = await import('../server/importer.js' as string);

const hoje = new Date().toLocaleDateString('sv-SE');
const produto = (categoria: string) => ({ codigo: `T-${categoria}`, descricao: 'TESTE', qtd: 100, unidade: 'kg', peso: 1, preco: 5, prazo: '7', categoria });
const corpo = (numero: string, over: Record<string, unknown> = {}) => ({
  numero,
  atencao: 'x',
  local: 'Natal',
  unidade: 'MRB - MARABÁ',
  dataEmissao: hoje,
  dataEmbarque: hoje,
  dataEntrega: hoje,
  entregas: [{ cliente: 'LOJA UM (123)', operacao: 9, destino: '', produtos: [produto('PÇS')] }],
  ...over,
});
const consultar = (sql: string, ...valores: (string | number)[]) => {
  const db = new DatabaseSync(api.db, { readOnly: true });
  try {
    return (db.prepare(sql).all(...valores) as Record<string, unknown>[]).map((l) => ({ ...l }));
  } finally {
    db.close();
  }
};
const cargasDe = (numero: number) => consultar('SELECT id FROM orders WHERE number = ? ORDER BY id', numero).map((l) => l.id);
const entregas = (id: string) => consultar('SELECT seq, name, status, weight_kg FROM deliveries WHERE order_id = ? ORDER BY seq', id);
const marcarEntregue = (id: string) => {
  const db = new DatabaseSync(api.db);
  db.prepare("UPDATE deliveries SET status = 'entregue' WHERE order_id = ?").run(id);
  db.close();
};
const gerar = async (numero: string, over: Record<string, unknown> = {}) => {
  const resposta = await api.post('/api/emissor/pedidos', corpo(numero, over));
  assert.equal(resposta.status, 200);
  return resposta.json();
};
const gestao = (metodo: string, rota: string, dados?: unknown) =>
  fetch(`${api.url}/api/gestao${rota}`, { method: metodo, headers: { 'Content-Type': 'application/json' }, body: dados ? JSON.stringify(dados) : undefined });
const planilha = (numero: number, revisao = 'R0') => {
  const pasta = fs.mkdtempSync(path.join(api.dir, 'planilha-'));
  const arquivo = path.join(pasta, `2026-12- 2 Pedido HAJAN PÇS nº${numero} - ${revisao} MRB.xlsx`);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[`Pedido HAJAN PÇS nº ${numero} - ${revisao} MRB`], [1, 'NOME DA PLANILHA', 10]]), 'P');
  XLSX.writeFile(wb, arquivo);
  return arquivo;
};

test('pedido gerado entra em Cargas com as entregas', async () => {
  const resposta = await gerar('55001');
  assert.deepEqual(resposta.avisos, []);
  assert.deepEqual(cargasDe(55001), ['pcs-55001-r0-mrb']);
  assert.deepEqual(entregas('pcs-55001-r0-mrb'), [{ seq: 1, name: 'LOJA UM', status: 'pendente', weight_kg: 100 }]);
});

test('pedido com PÇS e CXS vira uma carga de cada', async () => {
  await gerar('55002', { entregas: [{ cliente: 'LOJA UM (123)', operacao: 9, destino: '', produtos: [produto('PÇS'), produto('CXS')] }] });
  assert.deepEqual(cargasDe(55002), ['cxs-55002-r0-mrb', 'pcs-55002-r0-mrb']);
});

test('substituir atualiza a carga e mantém o status', async () => {
  marcarEntregue('pcs-55001-r0-mrb');
  await gerar('55001', { substituir: true, unidade: 'AFT - ALTA FLORESTA' });
  assert.deepEqual(cargasDe(55001), ['pcs-55001-r0-aft']);
  assert.equal(entregas('pcs-55001-r0-aft')[0].status, 'entregue');
});

test('renumerar e excluir no Histórico levam a carga junto', async () => {
  assert.equal((await gestao('PATCH', '/emitidos/55001', { numero: '55003' })).status, 200);
  assert.deepEqual(cargasDe(55001), []);
  assert.deepEqual(cargasDe(55003), ['pcs-55003-r0-aft']);
  assert.equal(entregas('pcs-55003-r0-aft')[0].status, 'entregue');
  assert.equal((await gestao('DELETE', '/emitidos/55003')).status, 200);
  assert.deepEqual(cargasDe(55003), []);
});

test('a planilha do mesmo pedido assume a carga, mesmo com outra revisão', async () => {
  await gerar('55004');
  marcarEntregue('pcs-55004-r0-mrb');
  await ingestFile(planilha(55004, 'R1'), 'xlsx', { force: true });
  assert.deepEqual(cargasDe(55004), ['pcs-55004-r1-mrb']);
  const [primeira] = entregas('pcs-55004-r1-mrb');
  assert.equal(primeira.name, 'NOME DA PLANILHA');
  assert.equal(primeira.status, 'entregue');
  const resposta = await gerar('55004', { substituir: true });
  assert.deepEqual(cargasDe(55004), ['pcs-55004-r1-mrb']);
  assert.match(resposta.avisos.join(), /planilha/);
});

test('pedidos gerados antes entram quando o servidor sobe, uma vez só', async () => {
  await gerar('55005');
  const db = new DatabaseSync(api.db);
  db.prepare('DELETE FROM orders WHERE number = 55005').run();
  db.close();
  doPedido.trazerPedidosGerados(banco.gravar());
  doPedido.trazerPedidosGerados(banco.gravar());
  assert.deepEqual(cargasDe(55005), ['pcs-55005-r0-mrb']);
});

test('carga excluída em Cargas não volta quando o servidor sobe', async () => {
  cargas.excluirCarga('pcs-55005-r0-mrb');
  doPedido.trazerPedidosGerados(banco.gravar());
  assert.deepEqual(cargasDe(55005), []);
});

test('carga renumerada em Cargas não é recriada com o número antigo', async () => {
  await gerar('55006');
  cargas.renumerarCarga('pcs-55006-r0-mrb', '55007');
  doPedido.trazerPedidosGerados(banco.gravar());
  assert.deepEqual(cargasDe(55006), []);
  assert.deepEqual(cargasDe(55007), ['pcs-55007-r0-mrb']);
});
