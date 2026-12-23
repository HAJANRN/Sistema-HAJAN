import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const { titulosEmAbertoPorGrupo } = await import('../server/abatimentos/titulosPorGrupo.js' as string);

const comPosicao = () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE abat_linhas (tipo TEXT NOT NULL, dados TEXT NOT NULL); CREATE TABLE abat_importacoes (tipo TEXT PRIMARY KEY, em TEXT NOT NULL)');
  const ins = db.prepare('INSERT INTO abat_linhas (tipo, dados) VALUES (?, ?)');
  ins.run('titulos', JSON.stringify({ grupo: '10', saldo: 150050 }));
  ins.run('titulos', JSON.stringify({ grupo: '10', saldo: 49950 }));
  ins.run('titulos', JSON.stringify({ grupo: '20', saldo: 100 }));
  ins.run('ap', JSON.stringify({ grupo: '10', saldo: 999999 }));
  db.prepare('INSERT INTO abat_importacoes (tipo, em) VALUES (?, ?)').run('titulos', '2026-12-18T14:48:51.174Z');
  return db;
};

test('soma o saldo dos títulos por grupo, em reais, e só dos títulos', () => {
  const r = titulosEmAbertoPorGrupo(comPosicao());
  assert.deepEqual(r.grupos, { '10': 2000, '20': 1 });
  assert.equal(r.posicaoEm, '2026-12-18T14:48:51.174Z');
});

test('sem as tabelas devolve vazio, sem erro', () => {
  const r = titulosEmAbertoPorGrupo(new DatabaseSync(':memory:'));
  assert.deepEqual(r, { posicaoEm: null, grupos: {} });
});
