import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import XLSX from 'xlsx';

const v = await import('../server/vendas/vendasJbs.js' as string);
const p = await import('../server/vendas/planilhaGrandesContas.js' as string);

/** Venda fictícia: códigos e nomes inventados. */
const venda = () => ({
  embarque: '2026-12-07',
  empresa: 'ITB',
  pedido_mae: '1234567',
  vendedor: 'Fulano',
  clientes: [
    { terceiro: '900001', loja: 'LOJA A', pedido_cliente: 'PC-1' },
    { terceiro: '900002', loja: '', pedido_cliente: '' },
  ],
  itens: [
    { codigo: '815', nome: 'PRODUTO TESTE UM', preco: 45, unidade_cod: '1', unidade: 'kg', min: 1, max: 150, qtds: [2000, 0] },
    { codigo: '9999', nome: 'PRODUTO TESTE DOIS', preco: 72.5, unidade_cod: '', unidade: 'cx', min: 1, max: 150, qtds: [0, 800] },
  ],
});

function banco() {
  const db = new DatabaseSync(':memory:');
  v.prepararVendas(db);
  return db;
}

test('salva, lista, altera e apaga uma venda', () => {
  const db = banco();
  const salva = v.salvarVenda(venda(), null, db);
  assert.equal(salva.empresa, 'ITB');
  assert.equal(salva.total_qtd, 2800);
  assert.equal(salva.itens.length, 2);

  const lista = v.listarVendas(db);
  assert.equal(lista.length, 1);
  assert.equal(lista[0].total_qtd, 2800);
  assert.equal(lista[0].clientes, 2);

  const alterada = v.salvarVenda({ ...venda(), pedido_mae: '7654321' }, salva.id, db);
  assert.equal(alterada.pedido_mae, '7654321');
  assert.equal(v.apagarVenda(salva.id, db), true);
  assert.throws(() => v.obterVenda(salva.id, db), /não encontrada/);
});

test('recusa venda incompleta ou fora do modelo', () => {
  const db = banco();
  assert.throws(() => v.salvarVenda({ ...venda(), embarque: '' }, null, db), /embarque/);
  assert.throws(() => v.salvarVenda({ ...venda(), empresa: ' ' }, null, db), /empresa/);
  assert.throws(() => v.salvarVenda({ ...venda(), clientes: [] }, null, db), /cliente/);
  const onze = Array.from({ length: 11 }, (_, i) => ({ terceiro: String(i), loja: '', pedido_cliente: '' }));
  assert.throws(() => v.salvarVenda({ ...venda(), clientes: onze }, null, db), /10 clientes/);
  assert.throws(() => v.salvarVenda({ ...venda(), itens: [] }, null, db), /produto/);
  const semQtd = venda();
  semQtd.itens[0].qtds = [0, 0];
  assert.throws(() => v.salvarVenda(semQtd, null, db), /quantidade/);
  const negativo = venda();
  negativo.itens[0].qtds = [-5, 0];
  assert.throws(() => v.salvarVenda(negativo, null, db), /quantidade/);
});

test('linhas totalmente vazias são ignoradas e quantidades acompanham os clientes', () => {
  const db = banco();
  const entrada = venda();
  entrada.itens.push({ codigo: '', nome: '', preco: 0, unidade_cod: '', unidade: '', min: 0, max: 0, qtds: [0, 0] });
  entrada.itens[0].qtds = [2000];
  const salva = v.salvarVenda(entrada, null, db);
  assert.equal(salva.itens.length, 2);
  assert.deepEqual(salva.itens[0].qtds, [2000, 0]);
});

test('nome do arquivo segue EMPRESA DD-MM', () => {
  assert.equal(p.nomeDoArquivo({ empresa: 'ITB', embarque: '2026-12-07' }), 'ITB 07-12.xlsx');
  assert.equal(p.nomeDoArquivo({ empresa: 'A/B', embarque: '2026-01-09' }), 'A-B 09-01.xlsx');
});

test('planilha sai no modelo Pedidos - Grandes Contas', () => {
  const buffer = p.gerarPlanilha(venda());
  const wb = XLSX.read(buffer, { type: 'buffer', cellFormula: true, cellDates: false });
  assert.deepEqual(wb.SheetNames, ['Pedido']);
  const ws = wb.Sheets.Pedido;
  const val = (r: string) => ws[r]?.v;
  const form = (r: string) => ws[r]?.f;

  assert.equal(val('C1'), 'Pedidos - Grandes Contas');
  assert.equal(val('B3'), 46363); // 07/12/2026 como data do Excel
  assert.equal(val('B4'), 'ITB');
  assert.equal(val('J1'), 900001);
  assert.equal(val('K1'), 900002);
  assert.equal(val('J2'), 'LOJA A');
  assert.equal(val('J3'), 'PC-1');
  assert.equal(val('J4'), 1234567);

  assert.equal(val('B8'), 815);
  assert.equal(val('C8'), 'PRODUTO TESTE UM');
  assert.equal(val('D8'), 45);
  assert.equal(val('E8'), 1);
  assert.equal(val('F8'), 'kg');
  assert.equal(val('G8'), 1);
  assert.equal(val('H8'), 150);
  assert.equal(val('J8'), 2000);
  assert.equal(val('K8'), undefined);
  assert.equal(val('K9'), 800);
  assert.equal(val('D9'), 72.5);

  assert.equal(form('I8'), 'SUM(J8:S8)');
  assert.equal(form('I7'), 'SUM(I8:I66)');
  assert.equal(form('J7'), 'SUM(J8:J66)');
});

test('texto com caracteres especiais não quebra o XML', () => {
  const entrada = venda();
  entrada.itens[0].nome = 'CORTE <A> & "B"';
  const wb = XLSX.read(p.gerarPlanilha(entrada), { type: 'buffer' });
  assert.equal(wb.Sheets.Pedido.C8.v, 'CORTE <A> & "B"');
});

test('recusa planilha com mais produtos do que cabem no modelo', () => {
  const entrada = venda();
  entrada.itens = Array.from({ length: 60 }, (_, i) => ({ ...entrada.itens[0], codigo: String(i + 1) }));
  assert.throws(() => p.gerarPlanilha(entrada), /59 produtos/);
});
