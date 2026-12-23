import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { cartoesParecidos } from '../server/cargas/cartoesParecidos.js';

function banco({ comAuxiliares = true } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE orders (id TEXT PRIMARY KEY, type TEXT, number INTEGER, route TEXT, ship_date TEXT, branch_instruction TEXT)');
  if (comAuxiliares) {
    db.exec('CREATE TABLE emissor_instrucoes_jbs (inst_filial TEXT, unidade TEXT)');
    db.exec('CREATE TABLE notas_drive (inst_filial TEXT)');
    db.exec('CREATE TABLE emissor_pedidos_clonagem (numero TEXT, categoria TEXT)');
    db.exec("INSERT INTO emissor_instrucoes_jbs VALUES ('984917', 'CGR'), ('556475', 'NVR')");
  }
  return db;
}
const cartao = (db: DatabaseSync, number: number, route: string, ship: string, instrucao: string | null, type = 'CXS') =>
  db.prepare('INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?)').run(`${type}-${number}`, type, number, route, ship, instrucao);
const busca = (db: DatabaseSync, extra = {}) => cartoesParecidos(db, { sigla: 'NVR', embarque: '2026-12-14', numero: '3876', ...extra });

test('acha o cartão sem instrução da mesma unidade', () => {
  const db = banco();
  cartao(db, 3871, 'NVR', '2026-12-11', null);
  assert.deepEqual(busca(db), [{ numero: '3871', rota: 'NVR', embarque: '2026-12-11', instrucao: '' }]);
});

test('acha cartão cuja instrução é de outra unidade', () => {
  const db = banco();
  cartao(db, 3871, 'NVR', '2026-12-11', '984917');
  assert.equal(busca(db).length, 1);
});

test('instrução digitada que ninguém conhece também conta', () => {
  const db = banco();
  cartao(db, 3871, 'NVR', '2026-12-11', '556384');
  assert.equal(busca(db).length, 1);
});

test('não acha cartão com instrução da própria unidade', () => {
  const db = banco();
  cartao(db, 3871, 'NVR', '2026-12-11', '556.475');
  assert.deepEqual(busca(db), []);
});

test('instrução só em notas_drive conta como conhecida', () => {
  const db = banco();
  db.exec("INSERT INTO notas_drive VALUES ('777001')");
  cartao(db, 3871, 'NVR', '2026-12-11', '777001');
  assert.deepEqual(busca(db), []);
});

test('não acha outra unidade, fora dos 7 dias, o próprio número nem cartão que não é CXS', () => {
  const db = banco();
  cartao(db, 3871, 'CGR', '2026-12-11', null);
  cartao(db, 3872, 'NVR', '2026-12-06', null);
  cartao(db, 3876, 'NVR', '2026-12-14', null);
  cartao(db, 2660, 'NVR', '2026-12-12', null, 'PCS');
  assert.deepEqual(busca(db), []);
});

test('sem as tabelas auxiliares nada quebra e a instrução digitada conta como desconhecida', () => {
  const db = banco({ comAuxiliares: false });
  cartao(db, 3871, 'NVR', '2026-12-11', '984917');
  assert.equal(busca(db).length, 1);
});

test('cartão emitido pelo site (tem clone) não é "parecido": a checagem de instrução já cobre', () => {
  const db = banco();
  cartao(db, 3871, 'NVR', '2026-12-11', null);
  db.exec("INSERT INTO emissor_pedidos_clonagem VALUES ('3871', 'CXS')");
  assert.deepEqual(busca(db), []);
});

test('clone de outra categoria não esconde o cartão', () => {
  const db = banco();
  cartao(db, 3871, 'NVR', '2026-12-11', null);
  db.exec("INSERT INTO emissor_pedidos_clonagem VALUES ('3871', 'PÇS')");
  assert.equal(busca(db).length, 1);
});
