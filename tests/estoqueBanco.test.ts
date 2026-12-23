import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const { prepararEstoque, salvarEstoque, estoqueAtual } = await import('../server/vendas/estoqueBanco.js' as string);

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

const tabelaPrecos = (vigencia = 'Vigencia: 03 a 07/11') => ({
  vigencia,
  validaAte: '2026-11-07',
  itens: [
    { codigo: '121', comercial: 31, regua: 30 },
    { codigo: '999', comercial: 10, regua: null },
  ],
});

test('precosAtuais devolve null sem tabela', async () => {
  const { precosAtuais } = await import('../server/vendas/estoqueBanco.js' as string);
  assert.equal(precosAtuais(banco()), null);
});

test('guarda a tabela de preços por código e substitui a anterior', async () => {
  const { salvarPrecos, precosAtuais } = await import('../server/vendas/estoqueBanco.js' as string);
  const db = banco();
  salvarPrecos(db, tabelaPrecos(), 'a');
  salvarPrecos(db, { ...tabelaPrecos('Vigencia: 10 a 14/11'), itens: [{ codigo: '5', comercial: 7, regua: 6 }] }, 'b');
  const r = precosAtuais(db);
  assert.equal(r.vigencia, 'Vigencia: 10 a 14/11');
  assert.equal(r.recebidoEm, 'b');
  assert.deepEqual(r.porCodigo, { '5': { comercial: 7, regua: 6 } });
});

test('precosAtuais traz régua nula e validaAte', async () => {
  const { salvarPrecos, precosAtuais } = await import('../server/vendas/estoqueBanco.js' as string);
  const db = banco();
  salvarPrecos(db, tabelaPrecos(), 'a');
  const r = precosAtuais(db);
  assert.equal(r.validaAte, '2026-11-07');
  assert.deepEqual(r.porCodigo['999'], { comercial: 10, regua: null });
});

test('produtosDisponiveis junta as unidades com estoque e o preço pelo código', async () => {
  const { produtosDisponiveis, salvarPrecos } = await import('../server/vendas/estoqueBanco.js' as string);
  const db = banco();
  salvarEstoque(
    db,
    planilha('2026-12-10', [
      linha('2026-12-10', 'CPG', 'CONGELADO', '121', 5),
      linha('2026-12-10', 'AFT', 'CONGELADO', '121', 7),
      linha('2026-12-10', 'AFT', 'CONGELADO', '2', 0),
      linha('2026-12-10', 'AFT', 'CONGELADO', '3', -4),
      linha('2026-12-10', 'AFT', 'RESFRIADO', '9', 1),
      linha('2026-12-11', 'AFT', 'CONGELADO', '8', 1),
    ]),
    'a',
  );
  salvarPrecos(db, tabelaPrecos(), 'p');
  const r = produtosDisponiveis(db);
  assert.deepEqual(r.produtos, [
    { codigo: '121', descricao: 'PRODUTO 121', unidades: ['AFT', 'CPG'], quantidades: { AFT: 7, CPG: 5 }, preco: 31, regua: 30 },
  ]);
  assert.deepEqual(r.datas, ['2026-12-10', '2026-12-11']);
  assert.deepEqual(r.temperaturas, ['CONGELADO', 'RESFRIADO']);
  assert.deepEqual(r.unidades, ['AFT', 'CPG']);
  assert.equal(r.data, '2026-12-10');
  assert.equal(r.temperatura, 'CONGELADO');
  assert.equal(r.vigencia, 'Vigencia: 03 a 07/11');
  const resf = produtosDisponiveis(db, { temperatura: 'RESFRIADO', data: '2026-12-10' });
  assert.deepEqual(resf.produtos.map((p: { codigo: string }) => p.codigo), ['9']);
  assert.equal(resf.produtos[0].preco, null);
});

test('produtosDisponiveis: filtro inválido volta ao padrão, sem planilha dá null e sem tabela não tem vigência', async () => {
  const { produtosDisponiveis } = await import('../server/vendas/estoqueBanco.js' as string);
  assert.equal(produtosDisponiveis(banco()), null);
  const db = banco();
  salvarEstoque(db, planilha('2026-12-10'), 'a');
  const r = produtosDisponiveis(db, { data: 'ontem', temperatura: "'; --" });
  assert.equal(r.data, '2026-12-10');
  assert.equal(r.vigencia, null);
  assert.equal(r.validaAte, null);
});
