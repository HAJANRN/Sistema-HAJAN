import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { aplicarCodigoNovoDaPontaDeAgulha as aplicar } from '../server/produtoRenumerado.js';

function cenario() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE emissor_produtos (codigo TEXT, descricao TEXT);
    CREATE TABLE cad_produtos (codigo TEXT, descricao TEXT, ativo INTEGER, atualizado_em TEXT);
    INSERT INTO emissor_produtos VALUES ('367630', 'P. Agulha Boi S/ Fralda'), ('371842', 'P. Agulha Boi'), ('1', 'Outro');
    INSERT INTO cad_produtos VALUES ('371842', 'P. Agulha Boi', 1, 'x'), ('371842', 'P. Agulha Boi S/ Fralda', 1, 'x')`);
  return db;
}
const linhas = (db: DatabaseSync, sql: string) => db.prepare(sql).all().map((l) => ({ ...l }));

test('o código antigo sai da digitação e o 371842 passa a ser o sem fralda', () => {
  const db = cenario();
  assert.equal(aplicar(db), true);
  assert.deepEqual(linhas(db, 'SELECT * FROM emissor_produtos ORDER BY codigo'), [
    { codigo: '1', descricao: 'Outro' },
    { codigo: '371842', descricao: 'P. Agulha Boi S/ Fralda' },
  ]);
  assert.deepEqual(linhas(db, 'SELECT descricao FROM cad_produtos WHERE ativo = 1'), [{ descricao: 'P. Agulha Boi S/ Fralda' }]);
  assert.equal(aplicar(db), false);
});

test('sem o 371842 na lista, não apaga o código antigo', () => {
  const db = cenario();
  db.exec("DELETE FROM emissor_produtos WHERE codigo = '371842'");
  assert.equal(aplicar(db), false);
  assert.equal(linhas(db, "SELECT 1 FROM emissor_produtos WHERE codigo = '367630'").length, 1);
});
