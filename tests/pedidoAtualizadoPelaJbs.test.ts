import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const { aplicarInstrucaoAoClone, atualizarPedidosPelasInstrucoes } = await import(
  '../server/emissor/pedidoAtualizadoPelaJbs.js' as string
);

const amanha = new Date(Date.now() + 5 * 86_400_000);
const br = (d: Date) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;

const clone = () => ({
  numero: '3878',
  categoria: 'CXS',
  unidade: 'RED - REDENÇÃO',
  data_embarque: br(amanha),
  data_entrega: br(new Date(amanha.getTime() + 3 * 86_400_000)),
  entregas: [
    { pedido_jbs: '1', inst_filial: '500.001', placa: 'AAA-1A11', motorista: 'João', transportadora: 'Alfa' },
    { pedido_jbs: '2', inst_filial: '500001', placa: 'AAA-1A11', motorista: 'João', transportadora: 'Alfa' },
  ],
});
const instrucao = (over: Record<string, unknown> = {}) => ({
  instFilial: '500001',
  placas: ['AAA1A11'],
  motoristas: ['JOÃO'],
  transportadoras: ['ALFA'],
  embarque: clone().data_embarque,
  ...over,
});

test('instrução igual ao pedido não muda nada', () => {
  const c = clone();
  const { clone: novo, trocas } = aplicarInstrucaoAoClone(c, instrucao());
  assert.equal(novo, c);
  assert.deepEqual(trocas, []);
});

test('troca placa, motorista, transportadora e data de embarque', () => {
  const { clone: novo, trocas } = aplicarInstrucaoAoClone(
    clone(),
    instrucao({ placas: ['BBB2B22', 'CCC3C33'], motoristas: ['PEDRO'], transportadoras: ['BETA'], embarque: '30/12/2030' }),
  );
  assert.equal(novo.entregas[0].placa, 'BBB-2B22 CCC-3C33');
  assert.equal(novo.entregas[1].motorista, 'PEDRO');
  assert.equal(novo.entregas[1].transportadora, 'BETA');
  assert.equal(novo.data_embarque, '30/12/2030');
  assert.deepEqual(new Set(trocas.map((t: { campo: string }) => t.campo)), new Set(['placa', 'motorista', 'transportadora', 'data de embarque']));
});

test('mais de um motorista ou três placas não são aplicados; data de entrega nunca muda', () => {
  const { clone: novo } = aplicarInstrucaoAoClone(
    clone(),
    instrucao({ placas: ['A1', 'B2', 'C3'], motoristas: ['X', 'Y'], embarque: clone().data_embarque }),
  );
  assert.equal(novo.entregas[0].placa, 'AAA-1A11');
  assert.equal(novo.entregas[0].motorista, 'João');
  assert.equal(novo.data_entrega, clone().data_entrega);
});

test('outra Inst. Filial não mexe no pedido; pedido com duas filiais não muda a data', () => {
  assert.deepEqual(aplicarInstrucaoAoClone(clone(), instrucao({ instFilial: '999999', placas: ['ZZZ9Z99'] })).trocas, []);
  const duas = clone();
  duas.entregas[1].inst_filial = '500002';
  const { clone: novo } = aplicarInstrucaoAoClone(duas, instrucao({ embarque: '30/12/2030' }));
  assert.equal(novo.data_embarque, duas.data_embarque);
});

function banco() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE emissor_pedidos_clonagem (numero TEXT, categoria TEXT, criado_em TEXT, payload TEXT, PRIMARY KEY (numero, categoria))');
  db.exec('CREATE TABLE emissor_pedidos_semana (numero TEXT, categoria TEXT, sigla TEXT, data_embarque TEXT, data_entrega TEXT, criado_em TEXT, linhas TEXT)');
  db.prepare('INSERT INTO emissor_pedidos_clonagem VALUES (?, ?, ?, ?)').run('3878', 'CXS', 'x', JSON.stringify(clone()));
  db.prepare('INSERT INTO emissor_pedidos_semana VALUES (?, ?, ?, ?, ?, ?, ?)').run('3878', 'CXS', 'RED', '2030-01-01', '2030-01-04', 'x', '[]');
  return db;
}
const agente = () => {
  const chamadas: string[] = [];
  return {
    chamadas,
    backup: () => chamadas.push('backup'),
    sincronizar: async () => chamadas.push('sincronizar'),
    regerar: async () => chamadas.push('regerar'),
  };
};

test('primeira instrução vista só é aprendida; a mudança seguinte atualiza pedido, carga e PDF', async () => {
  const db = banco();
  const agir = agente();
  const avisos: string[] = [];
  const avisar = (a: { descricao: string }) => avisos.push(a.descricao);
  assert.deepEqual(await atualizarPedidosPelasInstrucoes(db, [instrucao({ placas: ['ZZZ9Z99'] })], agir, avisar), []);
  assert.deepEqual(agir.chamadas, []);

  const feitos = await atualizarPedidosPelasInstrucoes(db, [instrucao({ placas: ['BBB2B22'], embarque: '30/12/2030' })], agir, avisar);
  assert.equal(feitos.length, 1);
  assert.deepEqual(agir.chamadas, ['backup', 'sincronizar', 'regerar']);
  assert.match(avisos[0], /placa AAA-1A11 → BBB-2B22/);
  const gravado = JSON.parse((db.prepare('SELECT payload FROM emissor_pedidos_clonagem').get() as { payload: string }).payload);
  assert.equal(gravado.entregas[0].placa, 'BBB-2B22');
  assert.equal(gravado.data_embarque, '30/12/2030');
  assert.equal((db.prepare('SELECT data_embarque FROM emissor_pedidos_semana').get() as { data_embarque: string }).data_embarque, '2030-12-30');
});

test('a mesma instrução de novo não refaz nada, e uma correção manual não é desfeita', async () => {
  const db = banco();
  const agir = agente();
  const nova = instrucao({ placas: ['BBB2B22'] });
  await atualizarPedidosPelasInstrucoes(db, [instrucao({ placas: ['ZZZ9Z99'] })], agir);
  await atualizarPedidosPelasInstrucoes(db, [nova], agir);
  agir.chamadas.length = 0;
  db.prepare('UPDATE emissor_pedidos_clonagem SET payload = ?').run(JSON.stringify({ ...clone(), entregas: clone().entregas.map((e) => ({ ...e, placa: 'MAN-0A00' })) }));
  assert.deepEqual(await atualizarPedidosPelasInstrucoes(db, [nova], agir), []);
  assert.deepEqual(agir.chamadas, []);
});

test('erro ao regerar: o pedido fica pendente e a rodada seguinte refaz só a carga e o PDF', async () => {
  const db = banco();
  const agir = { ...agente(), regerar: async () => { throw new Error('sem pasta'); } };
  await atualizarPedidosPelasInstrucoes(db, [instrucao({ placas: ['ZZZ9Z99'] })], agente());
  const avisos: string[] = [];
  const log = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(await atualizarPedidosPelasInstrucoes(db, [instrucao({ placas: ['BBB2B22'] })], agir, (a: { descricao: string }) => avisos.push(a.descricao)), []);
  } finally {
    console.error = log;
  }
  assert.deepEqual(avisos, []);
  assert.match((db.prepare('SELECT resultado FROM pedidos_atualizados_jbs').get() as { resultado: string }).resultado, /erro: sem pasta/);
  assert.equal((db.prepare('SELECT COUNT(*) c FROM pedidos_jbs_pendentes').get() as { c: number }).c, 1);

  const certo = agente();
  await atualizarPedidosPelasInstrucoes(db, [instrucao({ placas: ['BBB2B22'] })], certo);
  assert.deepEqual(certo.chamadas, ['sincronizar', 'regerar']);
  assert.equal((db.prepare('SELECT COUNT(*) c FROM pedidos_jbs_pendentes').get() as { c: number }).c, 0);
});

test('duas instruções com a mesma Inst. Filial não fazem o pedido oscilar', async () => {
  const db = banco();
  const duas = (a: string, b: string) => [
    { ...instrucao({ placas: [a] }), chave: '1|500001' },
    { ...instrucao({ placas: [b] }), chave: '2|500001' },
  ];
  await atualizarPedidosPelasInstrucoes(db, duas('AAA1A11', 'BBB2B22'), agente());
  await atualizarPedidosPelasInstrucoes(db, duas('AAA1A11', 'BBB2B22'), agente());
  const agir = agente();
  assert.deepEqual(await atualizarPedidosPelasInstrucoes(db, duas('AAA1A11', 'BBB2B22'), agir), []);
  assert.deepEqual(agir.chamadas, []);
});

test('data de embarque fora de dd/mm/aaaa é ignorada', () => {
  const { clone: novo } = aplicarInstrucaoAoClone(clone(), instrucao({ embarque: '30/12/30' }));
  assert.equal(novo.data_embarque, clone().data_embarque);
});
