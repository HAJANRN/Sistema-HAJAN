import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';

const { lerHistorico, juntarPasta, planejarImportacao, importarHistorico } = await import(
  '../server/emissor/historicoEmissor.js' as string
);

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-'));
after(() => fs.rmSync(pasta, { recursive: true, force: true }));
let sequencia = 0;
const caminho = () => path.join(pasta, `b${++sequencia}.db`);

const ESQUEMA = `
  CREATE TABLE pedidos_semana (id INTEGER PRIMARY KEY AUTOINCREMENT, numero TEXT NOT NULL,
    categoria TEXT NOT NULL, sigla TEXT NOT NULL, data_embarque TEXT NOT NULL, data_entrega TEXT NOT NULL,
    criado_em TEXT NOT NULL, linhas TEXT NOT NULL, data_registro TEXT,
    UNIQUE (numero, categoria, sigla, data_embarque, data_entrega));
  CREATE TABLE pedidos_clonagem (numero TEXT PRIMARY KEY, criado_em TEXT NOT NULL, payload TEXT NOT NULL);
  CREATE TABLE instrucoes_jbs (instrucao TEXT NOT NULL, inst_filial TEXT NOT NULL, unidade TEXT NOT NULL,
    dt_instrucao TEXT, embarque TEXT, entrega TEXT, pedidos_jbs TEXT NOT NULL, pedidos_texto TEXT,
    criado_em TEXT NOT NULL, atualizado_em TEXT NOT NULL, PRIMARY KEY (instrucao, inst_filial));`;

interface Pedido {
  numero: string;
  sigla?: string;
  embarque?: string;
  payload?: string;
}

/** Banco no formato do Emissor Local, com nomes e números inventados. */
function bancoLocal(pedidos: Pedido[], modo = 'DELETE') {
  const arquivo = caminho();
  const db = new DatabaseSync(arquivo);
  db.exec(`PRAGMA journal_mode=${modo}`);
  db.exec(ESQUEMA);
  for (const p of pedidos) {
    const sigla = p.sigla ?? 'AAA';
    const embarque = p.embarque ?? '2026-11-03';
    db.prepare(
      `INSERT INTO pedidos_semana (numero, categoria, sigla, data_embarque, data_entrega, criado_em, linhas)
       VALUES (?, 'CXS', ?, ?, '2026-11-06', '2026-11-01T10:00:00', '[]')`,
    ).run(p.numero, sigla, embarque);
    db.prepare('INSERT INTO pedidos_clonagem VALUES (?, ?, ?)').run(
      p.numero,
      '2026-11-01T10:00:00',
      p.payload ?? JSON.stringify({ numero: p.numero, unidade: `${sigla} - TESTE`, entregas: [] }),
    );
  }
  db.prepare("INSERT INTO instrucoes_jbs VALUES ('111', '222', 'AAA', '', '', '', '[]', '', '2026-11-01T10:00:00', '2026-11-01T10:00:00')").run();
  db.close();
  return arquivo;
}

function bancoSite(pedidos: Pedido[] = []) {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE emissor_pedidos_semana (id INTEGER PRIMARY KEY AUTOINCREMENT, numero TEXT NOT NULL,
      categoria TEXT NOT NULL, sigla TEXT NOT NULL, data_embarque TEXT NOT NULL, data_entrega TEXT NOT NULL,
      criado_em TEXT NOT NULL, linhas TEXT NOT NULL,
      UNIQUE (numero, categoria, sigla, data_embarque, data_entrega));
    CREATE TABLE emissor_pedidos_clonagem (numero TEXT PRIMARY KEY, criado_em TEXT NOT NULL, payload TEXT NOT NULL);`);
  for (const p of pedidos) {
    db.prepare(
      `INSERT INTO emissor_pedidos_semana (numero, categoria, sigla, data_embarque, data_entrega, criado_em, linhas)
       VALUES (?, 'CXS', ?, ?, '2026-11-06', '2026-10-01T10:00:00', '["do site"]')`,
    ).run(p.numero, p.sigla ?? 'AAA', p.embarque ?? '2026-11-03');
  }
  return db;
}

const tudo = (db: DatabaseSync) =>
  JSON.stringify([
    db.prepare('SELECT * FROM emissor_pedidos_semana ORDER BY id').all(),
    db.prepare('SELECT * FROM emissor_pedidos_clonagem ORDER BY numero').all(),
  ]);

test('planeja só o que falta, decidindo pelo nº', () => {
  const historico = lerHistorico(bancoLocal([{ numero: '9001' }, { numero: '9002' }, { numero: '9003' }]));
  const plano = planejarImportacao(bancoSite([{ numero: '9002' }, { numero: '9003', sigla: 'BBB' }]), historico);
  // o 9002 do site não tem os dados de clonagem: entram só eles
  assert.deepEqual([plano.novos, plano.completados, plano.conflitos], [['9001'], ['9002'], ['9003']]);
});

test('linha quebrada não derruba o resto', () => {
  const historico = lerHistorico(
    bancoLocal([{ numero: '9001' }, { numero: '9004', payload: '{' }, { numero: '9005', embarque: '03/11/2026' }]),
  );
  const plano = planejarImportacao(bancoSite(), historico);
  assert.deepEqual([plano.invalidos, plano.novos], [['9004', '9005'], ['9001']]);
});

test('acrescenta com a data original, e importar de novo não muda nada', () => {
  const db = bancoSite([{ numero: '9002' }]);
  const historico = lerHistorico(bancoLocal([{ numero: '9001' }, { numero: '9002' }]));

  assert.deepEqual(importarHistorico(db, planejarImportacao(db, historico)), { pedidos: 1, instrucoes: 1 });
  const novo = db.prepare("SELECT criado_em FROM emissor_pedidos_clonagem WHERE numero = '9001'").get();
  assert.equal(novo?.criado_em, '2026-11-01T10:00:00');
  const antigo = db.prepare("SELECT linhas FROM emissor_pedidos_semana WHERE numero = '9002'").all();
  assert.deepEqual(antigo.map((r) => r.linhas), ['["do site"]']);
  // os dados de clonagem que faltavam entram sem mexer no resumo que já existia
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM emissor_pedidos_clonagem WHERE numero = '9002'").get()?.n, 1);

  const antes = tudo(db);
  assert.deepEqual(importarHistorico(db, planejarImportacao(db, historico)), { pedidos: 0, instrucoes: 0 });
  assert.equal(tudo(db), antes);
});

test('recusa arquivo que não é o banco do Emissor Local', () => {
  const texto = caminho();
  fs.writeFileSync(texto, 'isto não é um banco');
  assert.throws(() => lerHistorico(texto), { status: 400 });

  const outro = caminho();
  const db = new DatabaseSync(outro);
  db.exec('CREATE TABLE qualquer (x)');
  db.close();
  assert.throws(() => lerHistorico(outro), { status: 400 });
});

test('cópia de banco em modo WAL não vira erro 500', () => {
  const copia = caminho();
  fs.copyFileSync(bancoLocal([{ numero: '9001' }], 'WAL'), copia);
  try {
    assert.equal(lerHistorico(copia).semana.length, 1);
  } catch (erro) {
    assert.equal((erro as { status?: number }).status, 400);
  }
});

test('registro fora do formato fica de fora, inclusive instrução', () => {
  const arquivo = bancoLocal([
    { numero: '9001' },
    { numero: '9006', payload: '{"numero":"9006","entregas":"x"}' },
    { numero: '9007', sigla: '<script>' },
  ]);
  const db = new DatabaseSync(arquivo);
  const instrucao = db.prepare("INSERT INTO instrucoes_jbs VALUES (?, ?, 'AAA', '', '', '', ?, '', ?, ?)");
  const agora = '2026-11-01T10:00:00';
  instrucao.run('333', '444', 'não é json', agora, agora);
  instrucao.run('555', '666', '{"a":1}', agora, agora);
  instrucao.run('<b>', '777', '[]', agora, agora);
  db.close();

  const plano = planejarImportacao(bancoSite(), lerHistorico(arquivo));
  assert.deepEqual(plano.novos, ['9001']);
  assert.deepEqual(plano.instrucoes.map((i: { instrucao: string }) => i.instrucao), ['111']);
  assert.deepEqual(plano.invalidos, ['9006', '9007', 'instrução 333', 'instrução 555', 'instrução <b>']);
});

const daPasta = (numero: string, sigla = 'AAA') => ({
  nome: `${numero}.json`,
  texto: JSON.stringify({
    numero, categoria: 'CXS', unidade: `${sigla} - TESTE`, data_pedido: '01/11/2026', data_embarque: '03/11/2026', entregas: [],
  }),
});
const linhasDe = (db: DatabaseSync, tabela: string, numero: string) =>
  db.prepare(`SELECT COUNT(*) AS n FROM ${tabela} WHERE numero = ?`).get(numero)?.n;

test('o arquivo da pasta completa o pedido que no banco só tem o resumo semanal', () => {
  const banco = lerHistorico(bancoLocal([{ numero: '9001' }]));
  const semClone = { ...banco, clones: [] };
  const db = bancoSite();
  importarHistorico(db, planejarImportacao(db, juntarPasta(semClone, [daPasta('9001')])));
  assert.equal(linhasDe(db, 'emissor_pedidos_clonagem', '9001'), 1);
});

test('pasta e banco enviados em qualquer ordem terminam iguais', () => {
  const banco = lerHistorico(bancoLocal([{ numero: '9001' }]));
  for (const [primeiro, depois] of [
    [juntarPasta(undefined, [daPasta('9001')]), banco],
    [{ ...banco, clones: [] }, juntarPasta(undefined, [daPasta('9001')])],
  ]) {
    const db = bancoSite();
    importarHistorico(db, planejarImportacao(db, primeiro));
    const plano = planejarImportacao(db, depois);
    assert.deepEqual([plano.completados, plano.novos, plano.conflitos], [['9001'], [], []]);
    importarHistorico(db, plano);
    assert.equal(linhasDe(db, 'emissor_pedidos_semana', '9001'), 1);
    assert.equal(linhasDe(db, 'emissor_pedidos_clonagem', '9001'), 1);
    assert.deepEqual(planejarImportacao(db, depois).completados, []);
  }
});

test('a categoria do nome do clone evita duplicar o registro quando o número existe em outra categoria', () => {
  const historico = {
    semana: [{ numero: '9001', categoria: 'CHQ' }, { numero: '9001', categoria: 'SPG' }],
    clones: [{
      numero: '9001',
      payload: JSON.stringify({ numero: '9001', entregas: [{ produtos: [{ categoria: 'CHQ' }] }] }),
    }],
    instrucoes: [],
  };
  const clone = {
    nome: 'CHQ-9001.json',
    texto: JSON.stringify({ numero: '9001', unidade: 'AAA - TESTE', entregas: [] }),
  };

  assert.equal(juntarPasta(historico, [clone]).clones.length, 1);
});

test('outro pedido da mesma categoria e mesmo número continua sendo conflito', () => {
  const db = bancoSite([{ numero: '9001', sigla: 'BBB' }]);
  const plano = planejarImportacao(db, juntarPasta(undefined, [daPasta('9001')]));
  assert.deepEqual([plano.conflitos, plano.completados, plano.clones], [['9001'], [], []]);
});

test('importa o mesmo número em categorias diferentes como pedidos distintos', () => {
  const historico = {
    semana: ['CHQ', 'SPG'].map((categoria) => ({
      numero: '9001',
      categoria,
      sigla: categoria === 'CHQ' ? 'AAA' : 'BBB',
      data_embarque: '2026-11-03',
      data_entrega: '2026-11-06',
      criado_em: '2026-11-01T10:00:00',
      linhas: '[]',
    })),
    clones: ['CHQ', 'SPG'].map((categoria) => ({
      numero: '9001',
      categoria,
      criado_em: '2026-11-01T10:00:00',
      payload: JSON.stringify({ numero: '9001', categoria, unidade: `${categoria === 'CHQ' ? 'AAA' : 'BBB'} - TESTE`, entregas: [] }),
    })),
    instrucoes: [],
  };
  const db = bancoSite();
  const plano = planejarImportacao(db, historico);
  assert.deepEqual(plano.conflitos, []);
  importarHistorico(db, plano);
  assert.equal(linhasDe(db, 'emissor_pedidos_semana', '9001'), 2);
  assert.equal(linhasDe(db, 'emissor_pedidos_clonagem', '9001'), 2);
});
