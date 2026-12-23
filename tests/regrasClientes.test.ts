import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { casaRegra, exigeSemFralda, lojasDaRegra, quantidadeFixa } from '../src/montagem/regrasClientes.ts';

const s = await import('../server/montagem/regrasClientesPcs.js' as string);

function banco() {
  const db = new DatabaseSync(':memory:');
  s.prepararRegras(db);
  return db;
}

test('as regras combinadas já entram preenchidas', () => {
  const regras = s.listarRegras(banco());
  assert.equal(regras.length, 11);
  assert.ok(exigeSemFralda(regras, 'REDE MAIS'));
  assert.ok(!quantidadeFixa(regras, 'REDE MAIS'));
});

test('a regra casa palavras na ordem, abreviadas ou com iniciais soltas', () => {
  assert.ok(casaRegra('DIST ALFA FILIAL', 'DISTRIBUIDORA DE CARNES ALFA FILIAL'));
  assert.ok(casaRegra('AB Cidade Um', 'A.B. SUPERMERCADOS CIDADE UM'));
  assert.ok(casaRegra('REDE BETA', 'CENTRAL DIST. REDEBETA'));
  assert.ok(!casaRegra('BETA DIST', 'DIST. BETA'));
  assert.ok(!casaRegra('AB CIDADE', 'C A B MERCADO CIDADE'));
  assert.ok(!casaRegra('', 'QUALQUER NOME'));
});

test('mostra em quais lojas e clientes a regra vale, sem repetir', () => {
  assert.deepEqual(lojasDaRegra('ALFA', ['ALFA ATACADO', 'ALFA ATACADO', 'LOJA B', null]), ['ALFA ATACADO']);
});

test('cria, altera e apaga uma regra, anotando quem fez', () => {
  const db = banco();
  const nova = s.criarRegra({ nome: ' Mercado  Alfa ', semFralda: true }, 'maria', db);
  assert.equal(nova.nome, 'MERCADO ALFA');
  assert.deepEqual([nova.semFralda, nova.qtdFixa, nova.atualizadoPor], [true, false, 'maria']);
  const alterada = s.atualizarRegra(nova.id, { nome: 'Mercado Alfa', semFralda: false, qtdFixa: true }, 'joao', db);
  assert.deepEqual([alterada.semFralda, alterada.qtdFixa, alterada.atualizadoPor], [false, true, 'joao']);
  s.apagarRegra(nova.id, db);
  assert.equal(s.listarRegras(db).length, 11);
});

test('recusa nome curto, regra sem restrição e nome repetido', () => {
  const db = banco();
  assert.throws(() => s.criarRegra({ nome: 'ab', semFralda: true }, 'x', db), /3 letras/);
  assert.throws(() => s.criarRegra({ nome: 'MERCADO ALFA' }, 'x', db), /restrição/);
  assert.throws(() => s.criarRegra({ nome: 'mirassol', qtdFixa: true }, 'x', db), /já existe/);
  assert.throws(() => s.apagarRegra(999, db), /não encontrada/);
});

test('regra apagada não volta ao reiniciar o servidor', () => {
  const db = banco();
  for (const regra of s.listarRegras(db)) s.apagarRegra(regra.id, db);
  s.prepararRegras(db);
  assert.deepEqual(s.listarRegras(db), []);
});
