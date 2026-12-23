import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const m = await import('../server/faturamento/instrucoesDoRelatorio.js' as string);

const banco = () => {
  const db = new DatabaseSync(':memory:');
  m.prepararInstrucoesDoRelatorio(db);
  return db;
};

const grupo = (filial: string, extra: Record<string, unknown> = {}, billing: Record<string, unknown> = {}) => ({
  key: filial,
  company: 'BAR',
  billing: {
    hasSales: true,
    instruction: '68686819-1',
    instructionCode: filial,
    instructionNumber: '26560750',
    billedAt: '2026-12-16',
    kg: 14600,
    value: 423400,
    clients: ['D RODRIGUES TAVARES'],
    cities: ['NATAL'],
    erpOrders: ['68686819'],
    invoices: [{ number: '566595', kind: 'venda', kg: 14600, value: 423400 }],
    ...billing,
  },
  ...extra,
});

const vazio = { instrucoesDePedidos: [] as string[], filiaisDaCarteira: [] as string[], notasDoDrive: [] as object[] };

test('guarda só grupo com venda e sem devolução; reler atualiza sem duplicar', () => {
  const db = banco();
  m.guardarInstrucoesDoRelatorio(db, [
    grupo('931252'),
    grupo('202808', {}, { instruction: 'DEVOLUÇÃO COM REVENDA' }),
    grupo('777', {}, { invoices: [{ number: '9', kind: 'devolucao', kg: 1, value: 1 }] }),
  ]);
  m.guardarInstrucoesDoRelatorio(db, [grupo('931252', {}, { invoices: [{ number: '566595', kind: 'venda', kg: 15000, value: 423400 }] })]);
  const linhas = db.prepare('SELECT inst_filial, kg FROM instrucoes_do_relatorio').all();
  assert.deepEqual(linhas.map((l: { inst_filial: string; kg: number }) => [l.inst_filial, l.kg]), [['931252', 15000]]);
});

test('vira carga "sem instrução fechada" com o código da instrução e a unidade', () => {
  const db = banco();
  m.guardarInstrucoesDoRelatorio(db, [grupo('931252')]);
  const [c] = m.cargasDoRelatorio(db, vazio);
  assert.equal(c.instrucao, '26560750');
  assert.deepEqual(c.filiais, [{ instFilial: '931252', unidade: 'BAR' }]);
  assert.equal(c.semInstrucaoFechada, true);
  assert.equal(c.data, '2026-12-16');
  assert.equal(c.kg, 14600);
  assert.equal(c.valor, 423400);
  assert.deepEqual(c.clientes, ['D RODRIGUES TAVARES']);
  assert.deepEqual(c.notas.map((n: { numero: string }) => n.numero), ['566595']);
});

test('instrução de pedido, da carteira ou anterior a dezembro não vira carga', () => {
  const db = banco();
  m.guardarInstrucoesDoRelatorio(db, [grupo('1'), grupo('2'), grupo('3', {}, { billedAt: '2026-11-30' })]);
  const r = m.cargasDoRelatorio(db, { ...vazio, instrucoesDePedidos: ['1'], filiaisDaCarteira: ['2'] });
  assert.equal(r.length, 0);
});

test('KAENNE e ARAUJOFRIOS já vêm cortados, inclusive com nome maior', () => {
  const db = banco();
  m.guardarInstrucoesDoRelatorio(db, [
    grupo('10', {}, { clients: ['KAENNE ALIMENTOS'] }),
    grupo('11', {}, { clients: ['Kaenne Alimentos Ltda'] }),
    grupo('12', {}, { clients: ['ARAUJOFRIOS'] }),
    grupo('13'),
  ]);
  const r = m.cargasDoRelatorio(db, vazio);
  assert.deepEqual(r.map((c: { filiais: { instFilial: string }[] }) => c.filiais[0].instFilial), ['13']);
  assert.deepEqual(m.clientesIgnorados(db).sort(), ['ARAUJOFRIOS', 'KAENNE ALIMENTOS']);
});

test('ignorar e reativar cliente; reativar não é desfeito ao preparar de novo', () => {
  const db = banco();
  m.guardarInstrucoesDoRelatorio(db, [grupo('13')]);
  m.ignorarCliente(db, 'D Rodrigues Tavares');
  assert.equal(m.cargasDoRelatorio(db, vazio).length, 0);
  m.reativarCliente(db, 'D RODRIGUES TAVARES');
  assert.equal(m.cargasDoRelatorio(db, vazio).length, 1);
  m.reativarCliente(db, 'KAENNE ALIMENTOS');
  m.prepararInstrucoesDoRelatorio(db);
  assert.equal(m.clientesIgnorados(db).includes('KAENNE ALIMENTOS'), false);
});

test('com NF nas notas do Drive usa as notas do Drive; sem NF usa o relatório', () => {
  const db = banco();
  m.guardarInstrucoesDoRelatorio(db, [grupo('931252'), grupo('323801', {}, { instructionNumber: '26310793', invoices: [{ number: '5704', kind: 'venda', kg: 4968, value: 139112 }] })]);
  const drive = [{ numero: '566595', inst_filial: '931.252', emissao: '2026-12-16T10:00:00', destinatario: 'D RODRIGUES', valor: 400000, peso_liquido: 14000, atualizado_em: '2026-12-16T11:00:00Z' }];
  const r = m.cargasDoRelatorio(db, { ...vazio, notasDoDrive: drive });
  const a = r.find((c: { instrucao: string }) => c.instrucao === '26560750');
  const b = r.find((c: { instrucao: string }) => c.instrucao === '26310793');
  assert.equal(a.kg, 14000);
  assert.equal(a.valor, 400000);
  assert.equal(a.notas[0].atualizado_em, '2026-12-16T11:00:00Z');
  assert.equal(b.kg, 4968);
  assert.deepEqual(b.notas.map((n: { numero: string }) => n.numero), ['5704']);
});

test('filiais com o mesmo Código Instrução formam uma carga só', () => {
  const db = banco();
  m.guardarInstrucoesDoRelatorio(db, [grupo('21'), grupo('22', { company: 'RED' })]);
  const r = m.cargasDoRelatorio(db, vazio);
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].filiais.map((f: { instFilial: string }) => f.instFilial).sort(), ['21', '22']);
  assert.equal(r[0].kg, 29200);
});

test('unirCargas: a carteira vence e a mesma Inst. Filial não repete', () => {
  const daCarteira = [{ instrucao: '26078315', filiais: [{ instFilial: '5326307', unidade: 'JCL' }], notas: [], kg: 1, valor: 1, clientes: [], data: null }];
  const doRelatorio = [
    { instrucao: '26078315', filiais: [{ instFilial: '5326307', unidade: 'JCL' }], notas: [], kg: 1, valor: 1, clientes: [], data: null, semInstrucaoFechada: true },
    { instrucao: '26560750', filiais: [{ instFilial: '931252', unidade: 'BAR' }], notas: [], kg: 1, valor: 1, clientes: [], data: null, semInstrucaoFechada: true },
  ];
  const r = m.unirCargas(daCarteira, doRelatorio);
  assert.deepEqual(r.map((c: { instrucao: string }) => c.instrucao), ['26078315', '26560750']);
  assert.equal(r[0].semInstrucaoFechada, undefined);
});

test('nota que já é de um pedido faturado não vira carga', () => {
  const db = banco();
  m.guardarInstrucoesDoRelatorio(db, [grupo('931252')]);
  assert.equal(m.cargasDoRelatorio(db, { ...vazio, numerosFaturados: ['566595'] }).length, 0);
});

test('revenda também vira carga, com peso e valor das notas', () => {
  const db = banco();
  m.guardarInstrucoesDoRelatorio(db, [grupo('323800', {}, { hasSales: false, invoices: [{ number: '125505', kind: 'revenda', kg: 4968, value: 124207 }] })]);
  const [carga] = m.cargasDoRelatorio(db, vazio);
  assert.equal(carga.kg, 4968);
  assert.equal(carga.valor, 124207);
});

test('carga de PÇS (com número de pedido HAJAN) não é guardada', () => {
  const db = banco();
  m.guardarInstrucoesDoRelatorio(db, [grupo('50', { planNumber: 3866 })]);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM instrucoes_do_relatorio').get().c, 0);
});

test('cliente cortado tira só ele; a carga some se todos os clientes estão cortados', () => {
  const db = banco();
  m.guardarInstrucoesDoRelatorio(db, [grupo('60', {}, { clients: ['KAENNE ALIMENTOS', 'D RODRIGUES TAVARES LTDA'] })]);
  const r = m.cargasDoRelatorio(db, vazio);
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].clientes, ['D RODRIGUES TAVARES LTDA']);
});

test('mesma instrução na carteira e no relatório: um card só', () => {
  const daCarteira = [{ instrucao: 'X', filiais: [{ instFilial: '1', unidade: 'A' }], notas: [], kg: 1, valor: 1, clientes: [], data: null }];
  const doRelatorio = [{ instrucao: 'X', filiais: [{ instFilial: '2', unidade: 'B' }], notas: [], kg: 1, valor: 1, clientes: [], data: null, semInstrucaoFechada: true }];
  assert.equal(m.unirCargas(daCarteira, doRelatorio).length, 1);
});

test('releitura em que a carga virou só devolução apaga a linha antiga', () => {
  const db = banco();
  m.guardarInstrucoesDoRelatorio(db, [grupo('70')]);
  m.guardarInstrucoesDoRelatorio(db, [grupo('70', {}, { invoices: [{ number: '1', kind: 'devolucao', kg: 1, value: 1 }] })]);
  assert.equal(m.cargasDoRelatorio(db, vazio).length, 0);
});
