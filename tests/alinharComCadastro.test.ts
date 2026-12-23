import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { alinharPedidoComCadastro, alinharUmaVez } from '../server/cadastros/alinharComCadastro.js';
import { criar, importarDadosExistentes, prepararCadastros } from '../server/cadastros/cadastros.js';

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
  const cliente = db.prepare('INSERT INTO emissor_clientes VALUES (?,?,?,?,?,?,?,?,?)');
  cliente.run('100', 'MERCADO A (100)', '11.222.333/0001-81', '21 dias', 'Natal', 'RN', '', '', '100');
  cliente.run('101', 'MERCADO B (101)', '11.444.777/0001-61', '28 dias', 'Parnamirim', 'RN', '', '', '101');
  cliente.run('0', 'ESC JBS SE (0)', '', '', 'CIDADE', 'SE', '', '', '');
  const produto = db.prepare('INSERT INTO emissor_produtos VALUES (?,?,?,?,?,?,?,?,?,?)');
  produto.run('9001', 'CORTE A', '', 'pç', 15, '', '', '', '', 'PÇS');
  produto.run('9002', 'CORTE KG', '', 'kg', 1, '', '', '', '', 'CXS');
  prepararCadastros(db);
  importarDadosExistentes(db);
  return db;
}
const pedido = (db: DatabaseSync, tabela: string, codigo: string) =>
  db.prepare(`SELECT * FROM ${tabela} WHERE codigo = ?`).get(codigo) as Record<string, any>;

test('o pedido passa a ser igual ao Cadastros base, e a simulação não grava', () => {
  const db = banco();
  db.prepare("UPDATE cad_clientes_lojas SET prazo_padrao = '21/28/35 dias', cidade = 'Macaíba' WHERE codigo = '100'").run();
  db.prepare("UPDATE cad_produtos SET peso_padrao = 12, categoria = 'CXS' WHERE codigo = '9001'").run();

  const simulado = alinharPedidoComCadastro(db, { simular: true });
  assert.equal(simulado.trocas.length, 4);
  assert.equal(pedido(db, 'emissor_clientes', '100').prazo_padrao, '21 dias');

  const { trocas, erros } = alinharPedidoComCadastro(db);
  assert.deepEqual(erros, []);
  assert.equal(trocas.length, 4);
  assert.equal(pedido(db, 'emissor_clientes', '100').prazo_padrao, '21/28/35 dias');
  assert.equal(pedido(db, 'emissor_clientes', '100').cidade, 'Macaíba');
  assert.equal(pedido(db, 'emissor_produtos', '9001').peso, 12);
  assert.equal(pedido(db, 'emissor_produtos', '9001').categoria, 'CXS');
  assert.equal(alinharPedidoComCadastro(db, { simular: true }).trocas.length, 0);
});

test('campo vazio no Cadastros não apaga o pedido, e produto em kg mantém peso 1', () => {
  const db = banco();
  db.prepare("UPDATE cad_clientes_lojas SET prazo_padrao = NULL WHERE codigo = '101'").run();
  db.prepare("UPDATE cad_produtos SET peso_padrao = 30 WHERE codigo = '9002'").run();

  const { trocas } = alinharPedidoComCadastro(db);

  assert.deepEqual(trocas, []);
  assert.equal(pedido(db, 'emissor_clientes', '101').prazo_padrao, '28 dias');
  assert.equal(pedido(db, 'emissor_produtos', '9002').peso, 1);
});

test('código 0 (ESC, SEM DESTINO) fica fora do alinhamento', () => {
  const db = banco();
  db.prepare("UPDATE cad_clientes_lojas SET prazo_padrao = '99 dias' WHERE codigo = '0'").run();
  assert.deepEqual(alinharPedidoComCadastro(db).trocas, []);
  assert.equal(pedido(db, 'emissor_clientes', '0').prazo_padrao, '');
});

test('o alinhamento da primeira vez roda uma vez só e faz backup antes de mudar', () => {
  const db = banco();
  db.prepare("UPDATE cad_clientes_lojas SET prazo_padrao = '7 dias' WHERE codigo = '100'").run();
  let backups = 0;

  const primeira = alinharUmaVez(db, 'teste', '2026-12-12T00:00:00Z', () => void (backups += 1), []);
  assert.equal(primeira?.trocas.length, 1);
  assert.equal(backups, 1);

  db.prepare("UPDATE cad_clientes_lojas SET prazo_padrao = '8 dias' WHERE codigo = '100'").run();
  assert.equal(alinharUmaVez(db, 'teste', '2026-12-12T00:00:00Z', () => void (backups += 1), []), null);
  assert.equal(backups, 1);
  assert.equal(pedido(db, 'emissor_clientes', '100').prazo_padrao, '7 dias');
});

test('o que o pedido tem de certo corrige o Cadastros, e só o que não está na lista muda no pedido', () => {
  const db = banco();
  db.prepare("UPDATE cad_clientes_lojas SET prazo_padrao = '09 dias' WHERE codigo = '100'").run(); // pedido: 21 dias (certo)
  db.prepare("UPDATE cad_clientes_lojas SET prazo_padrao = '35 dias' WHERE codigo = '101'").run(); // pedido: 28 dias; Cadastros manda
  const lista = [{ tipo: 'cliente', codigo: '100', campo: 'prazo_padrao', cadastro: '09 dias' }];

  const feito = alinharUmaVez(db, 'lista', '2026-12-12T00:00:00Z', null, lista);

  assert.equal(feito?.cadastroCorrigido, 1);
  assert.equal(pedido(db, 'emissor_clientes', '100').prazo_padrao, '21 dias');
  assert.equal(pedido(db, 'cad_clientes_lojas', '100').prazo_padrao, '21 dias');
  assert.equal(pedido(db, 'emissor_clientes', '101').prazo_padrao, '35 dias');
});

test('Cadastros editado depois da lista não é desfeito', () => {
  const db = banco();
  db.prepare("UPDATE cad_clientes_lojas SET prazo_padrao = '45 dias' WHERE codigo = '100'").run();
  const lista = [{ tipo: 'cliente', codigo: '100', campo: 'prazo_padrao', cadastro: '09 dias' }];

  alinharUmaVez(db, 'lista2', '2026-12-12T00:00:00Z', null, lista);

  assert.equal(pedido(db, 'cad_clientes_lojas', '100').prazo_padrao, '45 dias');
  assert.equal(pedido(db, 'emissor_clientes', '100').prazo_padrao, '45 dias');
});
