import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'numeros-categoria-'));
const dbPath = path.join(dir, 'hajan.db');
const arquivos = path.join(dir, 'arquivos');
const clones = path.join(dir, 'clones');
fs.mkdirSync(arquivos);
fs.mkdirSync(clones);
process.env.FRIBOI_DB = dbPath;
process.env.FRIBOI_CLONES_DIR = clones;
process.env.FRIBOI_NUMERACAO_DIRS = arquivos;
process.env.FRIBOI_ANOTACOES_CXS_DIR = path.join(dir, 'anotacoes');

const db = new DatabaseSync(dbPath);
db.exec(`
  CREATE TABLE emissor_pedidos_semana (
    numero TEXT, categoria TEXT, sigla TEXT, data_embarque TEXT, data_entrega TEXT, criado_em TEXT
  );
  CREATE TABLE emissor_pedidos_clonagem (
    numero TEXT, categoria TEXT, criado_em TEXT, payload TEXT, PRIMARY KEY (numero, categoria)
  );
  CREATE TABLE orders (number INTEGER, type TEXT, ship_date TEXT);
`);
const inserido = db.prepare(
  'INSERT INTO emissor_pedidos_clonagem VALUES (?, ?, ?, ?)',
);
for (const [numero, categoria] of [['1', 'CHQ'], ['2', 'SPG']]) {
  const criado = '2024-01-01T10:00:00';
  const payload = JSON.stringify({
    numero,
    categoria,
    unidade: 'AAA - TESTE',
    data_embarque: '01/01/2024',
    data_entrega: '02/01/2024',
    entregas: [],
  });
  inserido.run(numero, categoria, criado, payload);
  db.prepare(
    `INSERT INTO emissor_pedidos_semana
       (numero, categoria, sigla, data_embarque, data_entrega, criado_em)
     VALUES (?, ?, 'AAA', '2024-01-01', '2024-01-02', ?)`,
  ).run(numero, categoria, criado);
}
db.prepare('INSERT INTO orders VALUES (3, ?, ?)').run('CHQ', '2024-01-01');
db.prepare('INSERT INTO orders VALUES (4, ?, ?)').run('SPG', '2024-01-01');
db.close();

for (const nome of [
  'Pedido Hajan CHQ nº 5 (Embarque AAA 01.01.24).pdf',
  'Pedido Hajan SPG nº 7 (Embarque AAA 01.01.24).pdf',
  'Pedido Hajan CXS nº 5000 (Embarque AAA 01.01.24).pdf',
]) {
  const arquivo = path.join(arquivos, nome);
  fs.writeFileSync(arquivo, '');
  const antigo = new Date('2024-01-01T00:00:00Z');
  fs.utimesSync(arquivo, antigo, antigo);
}

const { proximosNumeros } = await import('../server/emissor/emissorJbs.js' as string);
const { fechar } = await import('../server/emissor/emissorBanco.js' as string);

after(() => {
  fechar();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('CHQ e SPG mantêm suas sequências apesar de números antigos em disco e Cargas', async () => {
  const numeros = await proximosNumeros(['CHQ', 'SPG', 'CXS']);
  assert.equal(numeros.get('CHQ'), '6');
  assert.equal(numeros.get('SPG'), '008');
  assert.equal(numeros.get('CXS'), '');
});
