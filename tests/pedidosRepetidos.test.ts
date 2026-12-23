import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { instrucoesPelasNotas } from '../server/faturamento/instrucaoDasNotas.js';
import { notasUnicas, titulosDe } from '../src/financeiro.ts';

const casar = (nomes: string[], pool: string[]) => nomes.filter((n) => pool.includes(n));
const pedido = (id: string, number: number, route: string, embarque: string, type = 'CXS') => ({
  id, type, number, route, ship_date: embarque, delivery_date: embarque,
});
const nota = (inst: string, emissao: string, destinatario: string) => ({ inst_filial: inst, emissao, destinatario, placa_veiculo: null });

test('instrução das notas não é copiada para outro pedido que só tem o mesmo número', () => {
  const pedidos = [pedido('a', 36, 'AAA', '2026-12-01', 'SPG'), pedido('b', 36, 'BBB', '2023-01-01', 'CHQ')];
  const nomes = new Map([['a', ['CLIENTE A']], ['b', ['CLIENTE B']]]);
  const r = instrucoesPelasNotas(pedidos, nomes, [nota('111111', '2026-12-01', 'CLIENTE A')], casar);
  assert.deepEqual([...r.keys()], ['a']);
});

test('dois pedidos de mesmo número em unidades diferentes recebem cada um a sua instrução', () => {
  const pedidos = [pedido('a', 1, 'AAA', '2026-12-01'), pedido('b', 1, 'BBB', '2026-11-01')];
  const nomes = new Map([['a', ['CLIENTE A']], ['b', ['CLIENTE B']]]);
  const notas = [nota('111111', '2026-12-01', 'CLIENTE A'), nota('222222', '2026-11-01', 'CLIENTE B')];
  const r = instrucoesPelasNotas(pedidos, nomes, notas, casar);
  assert.equal(r.get('a')?.instrucao, '111.111');
  assert.equal(r.get('b')?.instrucao, '222.222');
});

test('instrução que o faturamento já deu a um pedido não é repetida em outro pelas notas', () => {
  const nomes = new Map([['sobra', ['CLIENTE A']]]);
  const r = instrucoesPelasNotas([pedido('sobra', 2652, 'MRB', '2026-12-01')], nomes,
    [nota('202454', '2026-12-01', 'CLIENTE A')], casar, new Set(['202454']));
  assert.equal(r.size, 0);
});

const venda = (number: string, kind = 'venda') => ({
  number, series: '1', date: '2026-11-10', client: 'CLIENTE A', clientCode: '1', kind, kg: 10, value: 100,
});
const faturado = (id: string, revision: string, invoices: unknown[]) =>
  ({ id, number: 3740, revision, client: 'CLIENTE A', billing: { billedAt: '2026-11-10', invoices } }) as never;

test('financeiro conta cada nota uma vez, mesmo ligada a duas revisões', () => {
  const pedidos = [faturado('r0', 'R0', [venda('1'), venda('9', 'devolucao')]), faturado('r1', 'R1', [venda('1'), venda('2'), venda('9', 'devolucao')])];
  assert.deepEqual(titulosDe(pedidos).map((t) => t.numero).sort(), ['1', '2']);
  assert.equal(notasUnicas(pedidos).filter((n) => n.nota.kind === 'devolucao').length, 1);
  assert.equal(notasUnicas(pedidos).find((n) => n.nota.number === '1')?.pedido.id, 'r1');
});

// --- faturamento: planilha mais nova não empurra a instrução para outro pedido
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-teste-fat-'));
process.env.FRIBOI_DB = path.join(dir, 'hajan.db');
const store = await import('../server/base/store.js' as string);
store.initStore();
after(() => {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // no Windows o banco aberto segura o arquivo; a pasta temporária fica para o sistema limpar
  }
});

test('reexportação do faturamento mantém a instrução no mesmo pedido', () => {
  const db = new DatabaseSync(process.env.FRIBOI_DB!);
  const inserir = (id: string, number: number, nomes: string[]) => {
    db.prepare(`INSERT INTO orders (id, type, number, revision, route, ship_date, delivery_date, updated_at)
      VALUES (?, 'CXS', ?, 'R0', 'MRB', '2026-11-24', '2026-11-29', 'x')`).run(id, number);
    nomes.forEach((nome, seq) => db.prepare('INSERT INTO deliveries (order_id, seq, name) VALUES (?, ?, ?)').run(id, seq, nome));
  };
  inserir('certo', 3834, ['AURORA', 'BOREAL', 'CIPRESTE', 'FULANO SILVA']);
  inserir('outro', 3828, ['AURORA', 'ESC JBS']);
  const clients = ['AURORA', 'BOREAL', 'CIPRESTE', 'DELTA'];
  const planilha = () => ({
    rows: 4,
    dataDate: '2026-11-25',
    groups: [{
      planNumber: null, company: 'MRB', rows: 4,
      billing: {
        kg: 100, value: 1000, rows: 4, hasSales: true, hasReturns: false, instruction: 'INSTRUCAO TESTE',
        instructionCode: '1543790', invoices: [venda('320461')], clients, cities: [], erpOrders: [], plates: [],
        deliveryDates: ['2026-11-29'], shipDates: ['2026-11-24'],
      },
    }],
  });
  const vinculos = () => db.prepare('SELECT order_id, source_file FROM billing ORDER BY source_file').all().map((l) => `${l.source_file}:${l.order_id}`);
  store.applyBilling('FATURAMENTO (5).xlsx', planilha());
  store.applyBilling('FATURAMENTO (7).xlsx', planilha());
  assert.deepEqual(vinculos(), ['FATURAMENTO (5).xlsx:certo', 'FATURAMENTO (7).xlsx:certo']);
  db.close();
});

test('planilhas parcial e completa vão para o mesmo pedido, em qualquer ordem de leitura', () => {
  const db = new DatabaseSync(process.env.FRIBOI_DB!);
  const clients = ['ORQUIDEA', 'PITANGA', 'QUARESMA', 'SEMPAR'];
  const planilha = (notas: string[]) => ({
    rows: notas.length,
    dataDate: '2026-11-25',
    groups: [{
      planNumber: null, company: 'RED', rows: notas.length,
      billing: {
        kg: 100, value: 1000, rows: notas.length, hasSales: true, hasReturns: false, instruction: 'INSTRUCAO TESTE',
        instructionCode: '361024', invoices: notas.map((n) => venda(n)), clients, cities: [], erpOrders: [], plates: [],
        deliveryDates: ['2026-11-19'], shipDates: ['2026-11-18'],
      },
    }],
  });
  db.prepare(`INSERT INTO orders (id, type, number, revision, route, ship_date, delivery_date, updated_at)
    VALUES ('red', 'CXS', 3814, 'R0', 'RED', '2026-11-18', '2026-11-19', 'x')`).run();
  ['ORQUIDEA', 'PITANGA'].forEach((nome, seq) =>
    db.prepare('INSERT INTO deliveries (order_id, seq, name) VALUES (?, ?, ?)').run('red', seq, nome));
  const vinculados = () => db.prepare("SELECT source_file f FROM billing WHERE order_id = 'red' ORDER BY f").all().map((l) => l.f);
  for (const ordem of [['parcial', 'completa'], ['completa', 'parcial']]) {
    db.exec("DELETE FROM billing WHERE order_id = 'red'");
    for (const nome of ordem) store.applyBilling(nome, planilha(nome === 'parcial' ? ['1'] : ['1', '2']));
    assert.deepEqual(vinculados(), ['completa', 'parcial'], `ordem ${ordem.join(' → ')}`);
  }
  db.close();
});

test('retrato sem número de nota sai quando as notas da instrução estão em outro pedido', () => {
  const db = new DatabaseSync(process.env.FRIBOI_DB!);
  const inserir = (id: string, number: number, data: string) => {
    db.prepare(`INSERT INTO orders (id, type, number, revision, route, ship_date, delivery_date, updated_at)
      VALUES (?, 'CXS', ?, 'R0', 'SMG', ?, ?, 'x')`).run(id, number, data, data);
    db.prepare('INSERT INTO deliveries (order_id, seq, name) VALUES (?, 0, ?)').run(id, 'HORTENSIA');
  };
  inserir('velho', 3788, '2026-09-04');
  inserir('novo', 3814, '2026-09-19');
  const planilha = (data: string, notas: string[]) => ({
    rows: 1,
    dataDate: data,
    groups: [{
      planNumber: null, company: 'SMG', rows: 1,
      billing: {
        kg: 100, value: 1000, rows: 1, hasSales: true, hasReturns: false, instruction: 'INSTRUCAO TESTE',
        instructionCode: '777000', invoices: notas.map((n) => venda(n)), clients: ['HORTENSIA'], cities: [],
        erpOrders: [], plates: [], deliveryDates: [data], shipDates: [data],
      },
    }],
  });
  const semNota = () => store.applyBilling('retrato', planilha('2026-09-04', []));
  const comNota = () => store.applyBilling('completa', planilha('2026-09-19', ['777']));
  const vinculos = () => db.prepare("SELECT order_id o FROM billing WHERE order_id IN ('velho', 'novo')").all().map((l) => l.o);
  for (const ordem of [[semNota, comNota], [comNota, semNota]]) {
    db.exec("DELETE FROM billing WHERE order_id IN ('velho', 'novo')");
    ordem.forEach((aplicar) => aplicar());
    assert.deepEqual(vinculos(), ['novo']);
  }
  db.exec("DELETE FROM billing WHERE order_id IN ('velho', 'novo')");
  semNota();
  assert.deepEqual(vinculos(), ['velho'], 'sem notas em outro pedido, o retrato fica');
  db.close();
});
