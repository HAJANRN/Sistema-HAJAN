import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const { prepararEstoque, salvarEstoque, estoqueAtual } = await import('../server/estoqueBanco.js' as string);

const linha = (data: string, unidade: string, temperatura: string, codigo: string, disponibilidade = 10) => ({
  data,
  unidade,
  temperatura,
  codigo,
  descricao: `PRODUTO ${codigo}`,
  disponibilidade,
  estoquePronto: 5,
  estoqueChao: 0,
});
const planilha = (data: string, linhas = [linha(data, 'AFT', 'CONGELADO', '1')]) => ({ data, linhas });
const banco = () => prepararEstoque(new DatabaseSync(':memory:'));

test('estoqueAtual devolve null sem nada', () => {
  assert.equal(estoqueAtual(banco()), null);
});

test('guarda a planilha mais recente e lista as opções de filtro', () => {
  const db = banco();
  salvarEstoque(db, planilha('2026-12-09', [linha('2026-12-09', 'AFT', 'CONGELADO', '1')]), '2026-12-09T10:00:00Z');
  salvarEstoque(
    db,
    planilha('2026-12-10', [
      linha('2026-12-10', 'AFT', 'CONGELADO', '2', 7),
      linha('2026-12-10', 'CPG', 'RESFRIADO', '3'),
      linha('2026-12-11', 'AFT', 'CONGELADO', '4'),
    ]),
    '2026-12-10T10:00:00Z',
  );
  const r = estoqueAtual(db);
  assert.equal(r.planilha, '2026-12-10');
  assert.equal(r.recebidoEm, '2026-12-10T10:00:00Z');
  assert.deepEqual(r.datas, ['2026-12-10', '2026-12-11']);
  assert.deepEqual(r.unidades, ['AFT', 'CPG']);
  assert.deepEqual(r.temperaturas, ['CONGELADO', 'RESFRIADO']);
  assert.deepEqual(r.selecionado, { data: '2026-12-10', unidade: 'AFT', temperatura: 'CONGELADO' });
  assert.deepEqual(r.itens.map((i: { codigo: string }) => i.codigo), ['2']);
  assert.equal(r.itens[0].disponibilidade, 7);
});

test('filtra por data, unidade e temperatura; filtro inválido volta ao padrão', () => {
  const db = banco();
  salvarEstoque(
    db,
    planilha('2026-12-10', [
      linha('2026-12-10', 'AFT', 'CONGELADO', '1'),
      linha('2026-12-10', 'CPG', 'RESFRIADO', '2'),
      linha('2026-12-11', 'CPG', 'RESFRIADO', '3'),
    ]),
    'a',
  );
  const cpg = estoqueAtual(db, { unidade: 'CPG', temperatura: 'RESFRIADO', data: '2026-12-11' });
  assert.deepEqual(cpg.itens.map((i: { codigo: string }) => i.codigo), ['3']);
  assert.deepEqual(cpg.selecionado, { data: '2026-12-11', unidade: 'CPG', temperatura: 'RESFRIADO' });
  const invalido = estoqueAtual(db, { unidade: 'XXX', temperatura: "'; DROP TABLE", data: 'ontem' });
  assert.deepEqual(invalido.selecionado, { data: '2026-12-10', unidade: 'AFT', temperatura: 'CONGELADO' });
});

test('mesma data de planilha substitui as linhas (sem duplicar)', () => {
  const db = banco();
  salvarEstoque(db, planilha('2026-12-10', [linha('2026-12-10', 'AFT', 'CONGELADO', '1'), linha('2026-12-10', 'AFT', 'CONGELADO', '2')]), 'a');
  salvarEstoque(db, planilha('2026-12-10', [linha('2026-12-10', 'AFT', 'CONGELADO', '1', 99)]), 'b');
  const r = estoqueAtual(db);
  assert.equal(r.itens.length, 1);
  assert.equal(r.itens[0].disponibilidade, 99);
  assert.equal(r.recebidoEm, 'b');
});

test('planilha mais antiga que a atual não substitui', () => {
  const db = banco();
  salvarEstoque(db, planilha('2026-12-10'), 'a');
  const r = salvarEstoque(db, planilha('2026-12-09', [linha('2026-12-09', 'AFT', 'CONGELADO', '9')]), 'b');
  assert.deepEqual(r, { salvo: false, motivo: 'mais-antiga' });
  assert.equal(estoqueAtual(db).planilha, '2026-12-10');
});

test('apaga planilhas com mais de 7 dias', () => {
  const db = banco();
  salvarEstoque(db, planilha('2026-12-01'), 'a');
  salvarEstoque(db, planilha('2026-12-10'), 'b');
  const datas = db.prepare('SELECT DISTINCT planilha FROM estoque_linhas').all();
  assert.deepEqual(datas.map((d: { planilha: string }) => d.planilha), ['2026-12-10']);
});
