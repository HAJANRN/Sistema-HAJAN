import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const { tabelasDoBanco, tamanhoDaPasta, backupsDoDisco } = await import('../server/base/usoDoDisco.js' as string);
const { podeAcessarApi } = await import('../server/usuarios/equipes.js' as string);

test('mede a tabela com PDFs incluindo os índices dela, da maior para a menor', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE pequena (a TEXT); CREATE TABLE pdfs (id INTEGER PRIMARY KEY, nome TEXT, pdf BLOB); CREATE INDEX pdfs_nome ON pdfs (nome)');
  db.prepare('INSERT INTO pequena VALUES (?)').run('x');
  for (let i = 0; i < 20; i += 1) db.prepare('INSERT INTO pdfs (nome, pdf) VALUES (?, ?)').run(`n${i}`, Buffer.alloc(50_000, 1));
  const tabelas = tabelasDoBanco(db) as { tabela: string; bytes: number; registros: number }[];
  assert.equal(tabelas[0].tabela, 'pdfs');
  assert.equal(tabelas[0].registros, 20);
  assert.ok(tabelas[0].bytes > 900_000);
  assert.equal(tabelas.filter((t) => t.tabela === 'pdfs_nome').length, 0);
});

test('soma pastas e lista backups do mais novo para o mais antigo', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'uso-'));
  try {
    fs.mkdirSync(path.join(pasta, 'sub'));
    fs.writeFileSync(path.join(pasta, 'a.bin'), Buffer.alloc(1000));
    fs.writeFileSync(path.join(pasta, 'sub', 'b.bin'), Buffer.alloc(500));
    assert.equal(tamanhoDaPasta(pasta), 1500);
    fs.utimesSync(path.join(pasta, 'a.bin'), new Date('2026-01-01'), new Date('2026-01-01'));
    const lista = backupsDoDisco(pasta) as { nome: string }[];
    assert.deepEqual(lista.map((b) => b.nome), ['a.bin']);
    assert.equal(tamanhoDaPasta(path.join(pasta, 'nao-existe')), 0);
    assert.deepEqual(backupsDoDisco(path.join(pasta, 'nao-existe')), []);
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true });
  }
});

test('só administração e TI veem o uso do disco', () => {
  assert.equal(podeAcessarApi('ti', 'GET', '/gestao/uso-do-disco'), true);
  assert.equal(podeAcessarApi('administracao', 'GET', '/gestao/uso-do-disco'), true);
  assert.equal(podeAcessarApi('logistica', 'GET', '/gestao/uso-do-disco'), false);
  assert.equal(podeAcessarApi('vendas', 'GET', '/gestao/uso-do-disco'), false);
});
