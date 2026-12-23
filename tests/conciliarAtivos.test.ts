import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { atualizar, criar, inativar, prepararCadastros } from '../server/cadastros/cadastros.js';
import { conciliarAoLigar, conciliarCadastros } from '../server/cadastros/cadastroParaPedido.js';
import { reativarAgulhaBoiInativada } from '../server/montagem/reparoPontaDeAgulha.js';

function banco() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE emissor_clientes (codigo TEXT, nome_formatado TEXT, cnpj TEXT, prazo_padrao TEXT, cidade TEXT, uf TEXT,
      observacao TEXT, status_cliente TEXT, codigo_centralizador TEXT);
    CREATE TABLE emissor_limites_clientes (codigo_centralizador TEXT, centralizador TEXT, limite REAL, disponivel REAL);
    CREATE TABLE emissor_produtos (codigo TEXT, descricao TEXT, produto_pedido TEXT, unidade TEXT, peso REAL,
      descricao_completa TEXT, estado_fisico TEXT, f_s_a TEXT, linha_marca TEXT, categoria TEXT);
    CREATE TABLE emissor_unidades_carregamento (sigla TEXT, nome TEXT, critica TEXT);
    CREATE TABLE orders (id TEXT PRIMARY KEY, route TEXT, ship_date TEXT);
    CREATE TABLE deliveries (order_id TEXT, seq INTEGER, name TEXT, city TEXT, uf TEXT);
  `);
  prepararCadastros(db);
  return db;
}
const produto = (codigo: string, descricao: string, extra: Record<string, unknown> = {}) => ({
  codigo, descricao, categoria: 'PÇS', unidade: 'pç', peso_padrao: 15, ...extra,
});
const noPedido = (db: DatabaseSync, codigo: string) =>
  db.prepare('SELECT * FROM emissor_produtos WHERE codigo = ?').all(codigo) as Array<Record<string, unknown>>;

test('código repetido com uma linha ativa e uma inativa entra no pedido', () => {
  const db = banco();
  criar('produtos', produto('367630', 'P. Agulha Boi S/ Fralda'), db);
  const copia = criar('produtos', produto('367630', 'P. Agulha Boi S/ Fralda', { categoria: null }), db);
  inativar('produtos', copia.id, db);
  conciliarCadastros(db);
  assert.equal(noPedido(db, '367630').length, 1);
});

test('todas as linhas do código inativas tiram o produto do pedido', () => {
  const db = banco();
  const a = criar('produtos', produto('371842', 'P. Agulha Boi'), db);
  const b = criar('produtos', produto('371842', 'P. Agulha Boi'), db);
  inativar('produtos', a.id, db);
  inativar('produtos', b.id, db);
  assert.equal(noPedido(db, '371842').length, 0);
});

test('duas linhas ativas com o mesmo código não entram nem saem do pedido', () => {
  const db = banco();
  criar('produtos', produto('9100', 'CORTE X'), db);
  criar('produtos', produto('9100', 'CORTE X (2)'), db);
  db.prepare("DELETE FROM emissor_produtos WHERE codigo = '9100'").run();
  conciliarCadastros(db);
  assert.equal(noPedido(db, '9100').length, 0);
});

test('mudar o peso da linha ativa vale no pedido mesmo com cópia inativa do código', () => {
  const db = banco();
  const ativa = criar('produtos', produto('9200', 'CORTE Y'), db);
  const copia = criar('produtos', produto('9200', 'CORTE Y'), db);
  inativar('produtos', copia.id, db);
  assert.equal(noPedido(db, '9200').length, 1);
  atualizar('produtos', ativa.id, { peso_padrao: 20 }, db);
  assert.equal(noPedido(db, '9200')[0].peso, 20);
});

test('conciliar ao ligar o servidor cria o que faltava e é repetível', () => {
  const db = banco();
  criar('produtos', produto('9300', 'CORTE Z'), db);
  db.prepare("DELETE FROM emissor_produtos WHERE codigo = '9300'").run();
  conciliarAoLigar(db);
  assert.equal(noPedido(db, '9300').length, 1);
  conciliarAoLigar(db);
  assert.equal(noPedido(db, '9300').length, 1);
});

test('reparo reativa uma linha do 371842 inativada pela troca antiga e só quando todas estão inativas', () => {
  const db = banco();
  const a = criar('produtos', produto('371842', 'P. Agulha Boi'), db);
  const b = criar('produtos', produto('371842', 'P. Agulha Boi'), db);
  db.prepare("INSERT INTO emissor_produtos (codigo, descricao, unidade, peso, categoria) VALUES ('371842', 'P. Agulha Boi', 'pç', 15, 'PÇS')").run();
  db.prepare('UPDATE cad_produtos SET ativo = 0 WHERE id IN (?, ?)').run(a.id, b.id);
  assert.equal(reativarAgulhaBoiInativada(db), true);
  assert.deepEqual(
    db.prepare('SELECT id FROM cad_produtos WHERE codigo = ? AND ativo = 1').all('371842').map((l) => l.id),
    [a.id],
  );
  assert.equal(reativarAgulhaBoiInativada(db), false);
});

test('reparo não faz nada quando o pedido não tem o 371842', () => {
  const db = banco();
  const a = criar('produtos', produto('371842', 'P. Agulha Boi'), db);
  db.prepare('UPDATE cad_produtos SET ativo = 0 WHERE id = ?').run(a.id);
  db.prepare("DELETE FROM emissor_produtos WHERE codigo = '371842'").run();
  assert.equal(reativarAgulhaBoiInativada(db), false);
});
