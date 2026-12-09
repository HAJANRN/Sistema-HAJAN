import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const { prepararEstoque, salvarEstoque, estoqueAtual } = await import('../server/estoqueBanco.js' as string);

const item = (codigo: string, disponibilidade = 10) => ({
  codigo,
  descricao: `PRODUTO ${codigo}`,
  disponibilidade,
  estoquePronto: 5,
  carteiraAlocada: 1,
  reprocesso: 0,
  producaoPrevista: 0,
});
const planilha = (data: string, itens = [item('1')]) => ({ data, unidade: 'AFT', itens });
const banco = () => prepararEstoque(new DatabaseSync(':memory:'));

test('estoqueAtual devolve null sem nada', () => {
  assert.equal(estoqueAtual(banco()), null);
});

test('guarda e devolve a planilha mais recente', () => {
  const db = banco();
  salvarEstoque(db, planilha('2026-12-09', [item('1')]), '2026-12-09T10:00:00Z');
  const r = salvarEstoque(db, planilha('2026-12-10', [item('2', 7), item('3')]), '2026-12-10T10:00:00Z');
  assert.equal(r.salvo, true);
  const atual = estoqueAtual(db);
  assert.equal(atual.data, '2026-12-10');
  assert.equal(atual.unidade, 'AFT');
  assert.equal(atual.recebidoEm, '2026-12-10T10:00:00Z');
  assert.deepEqual(atual.itens.map((i: { codigo: string }) => i.codigo), ['2', '3']);
  assert.equal(atual.itens[0].disponibilidade, 7);
});

test('mesma data substitui as linhas (sem duplicar)', () => {
  const db = banco();
  salvarEstoque(db, planilha('2026-12-10', [item('1'), item('2')]), 'a');
  salvarEstoque(db, planilha('2026-12-10', [item('1', 99)]), 'b');
  const atual = estoqueAtual(db);
  assert.equal(atual.itens.length, 1);
  assert.equal(atual.itens[0].disponibilidade, 99);
  assert.equal(atual.recebidoEm, 'b');
});

test('data mais antiga que a atual não substitui', () => {
  const db = banco();
  salvarEstoque(db, planilha('2026-12-10'), 'a');
  const r = salvarEstoque(db, planilha('2026-12-09', [item('9')]), 'b');
  assert.deepEqual(r, { salvo: false, motivo: 'mais-antiga' });
  assert.equal(estoqueAtual(db).data, '2026-12-10');
});

test('apaga planilhas com mais de 7 dias da data mais recente', () => {
  const db = banco();
  salvarEstoque(db, planilha('2026-12-01'), 'a');
  salvarEstoque(db, planilha('2026-12-10'), 'b');
  const datas = db.prepare('SELECT DISTINCT data FROM estoque_disponivel').all();
  assert.deepEqual(datas.map((d: { data: string }) => d.data), ['2026-12-10']);
});
