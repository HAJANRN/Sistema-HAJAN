import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { origemDaUnidade, preencherOrigemDasUnidades } from '../server/cadastros/origemUnidade.js';

test('acha cidade e UF pelo nome da unidade', () => {
  assert.deepEqual(origemDaUnidade('ATO', 'ARAGUAINA'), { cidade: 'ARAGUAINA', uf: 'TO' });
  assert.deepEqual(origemDaUnidade('MRB', 'MARABÁ'), { cidade: 'MARABA', uf: 'PA' });
});

test('sigla ambígua usa a UF combinada', () => {
  assert.equal(origemDaUnidade('RED', 'REDENÇÃO')?.uf, 'PA');
  assert.equal(origemDaUnidade('CGR', 'CAMPO GRANDE - CGR')?.uf, 'MS');
  assert.equal(origemDaUnidade('CPG', 'CAMPO GRANDE')?.uf, 'MS');
  assert.equal(origemDaUnidade('PDP', 'PEDRA PRETA')?.uf, 'MT');
});

test('tira sufixo romano e prefixo de desossa do nome', () => {
  assert.equal(origemDaUnidade('PVH', 'PORTO VELHO I')?.uf, 'RO');
  assert.equal(origemDaUnidade('RBR', 'RIO BRANCO II')?.uf, 'AC');
  assert.equal(origemDaUnidade('CLR', 'COLÍDER II')?.uf, 'MT');
  assert.equal(origemDaUnidade('LIF', 'Desossa - Lins')?.uf, 'SP');
});

test('nome que não é município fica sem origem', () => {
  assert.equal(origemDaUnidade('XXX', 'NOME QUE NAO EXISTE'), null);
  assert.equal(origemDaUnidade('CDT', 'CASA DE TÁBUA'), null);
  assert.equal(origemDaUnidade('YYY', ''), null);
});

test('preenche só as unidades vazias e nunca sobrescreve', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE cad_unidades (sigla TEXT, nome TEXT, cidade TEXT, uf TEXT)');
  db.prepare('INSERT INTO cad_unidades VALUES (?, ?, ?, ?)').run('ATO', 'ARAGUAINA', null, null);
  db.prepare('INSERT INTO cad_unidades VALUES (?, ?, ?, ?)').run('MRB', 'MARABÁ', 'X', 'Y');
  assert.equal(preencherOrigemDasUnidades(db), 1);
  const linhas = db.prepare('SELECT sigla, cidade, uf FROM cad_unidades ORDER BY sigla').all();
  assert.deepEqual({ ...linhas[0] }, { sigla: 'ATO', cidade: 'ARAGUAINA', uf: 'TO' });
  assert.deepEqual({ ...linhas[1] }, { sigla: 'MRB', cidade: 'X', uf: 'Y' });
});
