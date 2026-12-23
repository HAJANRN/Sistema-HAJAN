import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'transporte-'));
process.env.FRIBOI_DB = path.join(dir, 't.db');
process.env.FRIBOI_BACKUP_DIR = path.join(dir, 'b');
const store = await import('../server/base/store.js' as string);
const m = await import('../server/cargas/transporteInstrucao.js' as string);
const { prepararTabelasInstrucoes } = await import('../server/email/driveInstrucoes.js' as string);
store.initStore();

const jbs = (numero: string, extra = {}) => ({
  numero,
  placa: 'ABC1D23',
  motorista: 'JOAO TESTE',
  transportadora: 'TRANSP TESTE',
  cargas: [{ instrucao: '90000001', inst_filial: '500001' }],
  ...extra,
});
const emitido = (numero: string, pedidosJbs: string[], sigla = 'ITB', categoria = 'CXS') => ({
  numero,
  sigla,
  embarque: '',
  entrega: '',
  pedidosJbs: new Set(pedidosJbs),
  instFiliais: new Set<string>(),
  categorias: new Set([categoria]),
});
const linhasDe = (pedidos: object[], emitidos: object[]) => m.juntarTransporte(m.instrucoesComTransporte(pedidos), emitidos);
const pedido = (kg: number | null = 12000, route = 'ITB') => ({ number: '3120', route, total_kg: kg });
const escolher = (pedidos: object[], kg: number | null = 12000) =>
  m.transporteDoPedido(pedido(kg), linhasDe(pedidos, [emitido('3120', ['1', '2'])]), ['ITB']);

test('liga pelo pedido JBS e entrega o transporte', () => {
  assert.deepEqual(escolher([jbs('1'), jbs('2')]), {
    instrucao: '500.001',
    placas: ['ABC1D23'],
    transportadora: 'TRANSP TESTE',
    motorista: 'JOAO TESTE',
    conferir: null,
  });
});

test('pedido sem ligação direta fica sem nada', () => {
  assert.deepEqual(linhasDe([jbs('9')], [emitido('3120', ['1'])]), []);
});

test('carreta aceita duas placas; bitruck, só uma', () => {
  const duas = [jbs('1'), jbs('2', { placa: 'XYZ9A88' })];
  assert.deepEqual(escolher(duas, 25000).placas, ['ABC1D23', 'XYZ9A88']);
  assert.match(escolher(duas, 12000).conferir, /2 placas/);
  assert.deepEqual(escolher(duas, 12000).placas, []);
  assert.match(escolher([jbs('1', { placa: 'AAA1111/BBB2222' }), jbs('2')], 25000).conferir, /3 placas/);
});

test('duas instruções filiais ou dois motoristas pedem conferência', () => {
  const outraInst = escolher([jbs('1'), jbs('2', { cargas: [{ instrucao: '90000002', inst_filial: '500002' }] })]);
  assert.match(outraInst.conferir, /instruções filiais/);
  assert.equal(outraInst.instrucao, null);
  const doisMotoristas = escolher([jbs('1'), jbs('2', { motorista: 'OUTRO' })]);
  assert.match(doisMotoristas.conferir, /motorista/);
  assert.equal(doisMotoristas.motorista, null);
});

test('mesmo número em duas unidades só liga na unidade certa', () => {
  const linhas = linhasDe([jbs('1')], [emitido('3120', ['1'], 'SEN')]);
  assert.equal(m.transporteDoPedido(pedido(12000, 'ITB'), linhas, ['ITB', 'SEN']), null);
  assert.equal(m.transporteDoPedido(pedido(12000, 'SEN'), linhas, ['ITB', 'SEN']).motorista, 'JOAO TESTE');
});

test('mesmo número em CHQ e SPG recebe transporte da instrução correspondente', () => {
  const emitidos = [
    emitido('3120', ['1'], 'ITB', 'CHQ'),
    emitido('3120', ['2'], 'ITB', 'SPG'),
  ];
  const linhas = linhasDe([jbs('1'), jbs('2', { cargas: [{ instrucao: '90000002', inst_filial: '500002' }] })], emitidos);
  const chq = m.transporteDoPedido({ ...pedido(), type: 'CHQ' }, linhas, ['ITB']);
  const spg = m.transporteDoPedido({ ...pedido(), type: 'SPG' }, linhas, ['ITB']);
  assert.equal(chq.instrucao, '500.001');
  assert.equal(spg.instrucao, '500.002');
});

test('banco: o PDF mais novo vale, e o pedido recebe sem apagar o que foi digitado', () => {
  const db = new DatabaseSync(process.env.FRIBOI_DB!);
  prepararTabelasInstrucoes(db);
  const pdf = db.prepare(
    'INSERT INTO emissor_instrucoes_pdf (drive_id, nome, recebido_em, hash, pdf, duplicado, lido_em) VALUES (?, ?, ?, ?, ?, 0, ?)',
  );
  pdf.run('velho', 'a.pdf', '2026-12-01T10:00:00Z', 'h1', Buffer.from('velho'), 'x');
  pdf.run('novo', 'b.pdf', '2026-12-02T10:00:00Z', 'h2', Buffer.from('novo'), 'x');
  db.prepare("INSERT INTO orders (id, type, number, revision, route, total_kg, updated_at) VALUES ('a', 'CXS', '3120', 'R0', 'ITB', 12000, 'x')").run();
  db.prepare("INSERT INTO orders (id, type, number, revision, route, total_kg, plates, plates_auto, updated_at) VALUES ('b', 'CXS', '3121', 'R0', 'ITB', 12000, 'MANUAL1', 0, 'x')").run();
  const ler = (buffer: Buffer) => [jbs('1', { placa: buffer.toString() === 'novo' ? 'NEW1A11' : 'OLD1A11' }), jbs('2', { placa: '', cargas: [{ instrucao: '90000003', inst_filial: '500003' }] })];
  const emitidos = [emitido('3120', ['1']), emitido('3121', ['2'])];

  assert.equal(m.atualizarTransporte(db, emitidos, ler), true);
  assert.equal(m.atualizarTransporte(db, emitidos, ler), false);
  store.refreshAutoFields();

  const a = store.getOrder('a');
  assert.equal(a.plates, 'NEW1A11');
  assert.equal(a.branchInstruction, '500.001');
  assert.deepEqual(a.instrucaoTransporte, { transportadora: 'TRANSP TESTE', motorista: 'JOAO TESTE', conferir: null });
  assert.equal(store.getOrder('b').plates, 'MANUAL1');
  assert.equal(store.getOrder('b').branchInstruction, '500.003');

  // o PDF sai da janela guardada: o que já foi preenchido continua
  db.exec('DELETE FROM emissor_instrucoes_pdf');
  m.atualizarTransporte(db, emitidos, ler);
  store.refreshAutoFields();
  assert.equal(store.getOrder('a').plates, 'NEW1A11');
  db.close();
});

test('pedido sem número JBS se liga pela Inst. Filial anotada nele', () => {
  const db = new DatabaseSync(process.env.FRIBOI_DB!);
  db.prepare("INSERT INTO emissor_instrucoes_pdf (drive_id, nome, recebido_em, hash, pdf, duplicado, lido_em) VALUES ('z', 'z.pdf', '2026-12-03T10:00:00Z', 'h9', ?, 0, 'x')").run(Buffer.from('z'));
  db.prepare("INSERT INTO orders (id, type, number, revision, route, total_kg, branch_instruction, branch_instruction_auto, updated_at) VALUES ('c', 'CXS', '3300', 'R0', 'ITB', 12000, '600.001', 0, 'x')").run();
  const ler = () => [jbs('7', { cargas: [{ instrucao: '90000009', inst_filial: '600001' }] })];
  m.atualizarTransporte(db, [], ler);
  store.refreshAutoFields();
  assert.equal(store.getOrder('c').plates, 'ABC1D23');
  assert.equal(store.getOrder('c').instrucaoTransporte.motorista, 'JOAO TESTE');
  db.close();
});

test('nomes escritos de formas diferentes não pedem conferência; placas coladas contam duas', () => {
  const igual = escolher([jbs('1'), jbs('2', { motorista: ' Joao  Teste ' })]);
  assert.equal(igual.conferir, null);
  assert.equal(igual.motorista, 'JOAO TESTE');
  assert.match(escolher([jbs('1', { placa: 'AAA1111BBB2222' })]).conferir, /2 placas/);
});

test('o aviso de conferir some quando o pedido já tem placa', () => {
  const db = new DatabaseSync(process.env.FRIBOI_DB!);
  db.prepare("INSERT INTO emissor_instrucoes_pdf (drive_id, nome, recebido_em, hash, pdf, duplicado, lido_em) VALUES ('w', 'w.pdf', '2026-12-04T10:00:00Z', 'h8', ?, 0, 'x')").run(Buffer.from('w'));
  db.prepare("INSERT INTO orders (id, type, number, revision, route, total_kg, updated_at) VALUES ('d', 'CXS', '3400', 'R0', 'ITB', 12000, 'x')").run();
  const ler = () => [jbs('5', { cargas: [{ instrucao: '90000008', inst_filial: '600008' }] }), jbs('6', { motorista: 'OUTRO', cargas: [{ instrucao: '90000008', inst_filial: '600008' }] })];
  m.atualizarTransporte(db, [emitido('3400', ['5', '6'])], ler);
  assert.match(store.getOrder('d').instrucaoTransporte.conferir, /motorista/);
  db.prepare("UPDATE orders SET plates = 'MAN1A11', plates_auto = 0 WHERE id = 'd'").run();
  assert.equal(store.getOrder('d').instrucaoTransporte.conferir, null);
  db.close();
});
