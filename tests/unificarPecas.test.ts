import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { cadastro, pedidoNosso } from './jbsPdf.ts';

const { converterPecasSoEmKg, paresDePecas, pecasSoEmKg, unificarPecas } = await import('../server/montagem/pesoPecas.js' as string);
const { entregaDePedidoJbs } = await import('../server/emissor/emissorJbsMontagem.js' as string);

function bancoComDuplicatas() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE emissor_produtos (codigo TEXT, descricao TEXT, produto_pedido TEXT, unidade TEXT, peso REAL);
    INSERT INTO emissor_produtos VALUES
      ('204', 'Traseiro Vaca', 'TRASEIRO VACA KG', 'kg', 1),
      ('-204', 'Traseiro Vaca', 'TRASEIRO VACA PÇ', 'pç', 50),
      ('205', 'Dianteiro Vaca', 'DIANTEIRO VACA', 'kg', 1),
      ('-999', 'Peça sem par', 'PEÇA SEM PAR PÇ', 'pç', 10);
    CREATE TABLE cad_produtos (id INTEGER PRIMARY KEY, codigo TEXT, unidade TEXT, peso_padrao REAL, atualizado_em TEXT);
    INSERT INTO cad_produtos VALUES (1, '204', 'kg', 1, 'antes'), (2, '-204', 'pç', 50, 'antes');
    CREATE TABLE pcs_montagens (id INTEGER PRIMARY KEY, paradas TEXT);
    CREATE TABLE emissor_pedidos_clonagem (numero TEXT, payload TEXT);
  `);
  const produtos = [{ codigo: '-204', qtd: 3, unidade: 'pç', peso: 50 }];
  db.prepare('INSERT INTO pcs_montagens VALUES (1, ?)').run(JSON.stringify([{ nome: 'LOJA FICTICIA', produtos }]));
  db.prepare('INSERT INTO emissor_pedidos_clonagem VALUES (?, ?)').run('1', JSON.stringify({ entregas: [{ produtos }] }));
  return db;
}

test('junta o par kg/peça no código sem "-", vendido em peça com o peso da peça', () => {
  const db = bancoComDuplicatas();
  assert.equal(paresDePecas(db).length, 1);
  assert.equal(unificarPecas(db), 1);
  const linhas = db.prepare('SELECT * FROM emissor_produtos ORDER BY codigo').all().map((l) => ({ ...l }));
  assert.deepEqual(linhas, [
    { codigo: '-999', descricao: 'Peça sem par', produto_pedido: 'PEÇA SEM PAR PÇ', unidade: 'pç', peso: 10 },
    { codigo: '204', descricao: 'Traseiro Vaca', produto_pedido: 'TRASEIRO VACA', unidade: 'pç', peso: 50 },
    { codigo: '205', descricao: 'Dianteiro Vaca', produto_pedido: 'DIANTEIRO VACA', unidade: 'kg', peso: 1 },
  ]);
  assert.equal(unificarPecas(db), 0);
});

test('cadastro, montagens salvas e clones passam a apontar para o código que ficou', () => {
  const db = bancoComDuplicatas();
  unificarPecas(db);
  const cad = db.prepare('SELECT codigo, unidade, peso_padrao FROM cad_produtos').all().map((l) => ({ ...l }));
  assert.deepEqual(cad, [{ codigo: '204', unidade: 'pç', peso_padrao: 50 }]);
  const paradas = JSON.parse(String(db.prepare('SELECT paradas FROM pcs_montagens').get()!.paradas));
  assert.deepEqual(paradas[0].produtos[0], { codigo: '204', qtd: 3, unidade: 'pç', peso: 50 });
  const clone = JSON.parse(String(db.prepare('SELECT payload FROM emissor_pedidos_clonagem').get()!.payload));
  assert.equal(clone.entregas[0].produtos[0].codigo, '204');
});

test('funciona dentro de uma transação aberta (importação) e sem as tabelas opcionais', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE emissor_produtos (codigo TEXT, descricao TEXT, produto_pedido TEXT, unidade TEXT, peso REAL);
    INSERT INTO emissor_produtos VALUES ('1', 'A', 'A KG', 'kg', 1), ('-1', 'A', 'A PÇ', 'pç', 15);
    BEGIN IMMEDIATE`);
  assert.equal(unificarPecas(db), 1);
  db.exec('COMMIT');
  assert.equal(db.prepare('SELECT COUNT(*) AS total FROM emissor_produtos').get()!.total, 1);
});

test('pedido JBS: depois de unificado, item em KG continua em kg e item em PC vai em peça', () => {
  const unificado = {
    ...cadastro,
    produtos: [{ codigo: '8000', descricao: 'Traseiro Vaca', unidade: 'pç', peso: 50, categoria: 'PÇS' }],
  };
  const linha = (un: string, qtde: number) => {
    const pedido = {
      numero: pedidoNosso.numero,
      terceiro_codigo: '7000002',
      itens: [{ codigo: '8000', descricao: 'TRASEIRO VACA', qtde, un, preco: 20 }],
    };
    const { entrega, avisos } = entregaDePedidoJbs(unificado, pedido);
    const { codigo, qtd, unidade, peso } = entrega.produtos[0];
    return { codigo, qtd, unidade, peso, aviso: avisos.some((a: string) => a.includes('confira a quantidade')) };
  };
  assert.deepEqual(linha('KG', 300), { codigo: '8000', qtd: 300, unidade: 'kg', peso: 1, aviso: false });
  assert.deepEqual(linha('PC', 6), { codigo: '8000', qtd: 6, unidade: 'pç', peso: 50, aviso: false });
});

test('peça que só existia em kg passa a ser vendida em peça, no peso definido pelo escritório', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE emissor_produtos (codigo TEXT, descricao TEXT, unidade TEXT, peso REAL);
    INSERT INTO emissor_produtos VALUES ('205', 'Dianteiro Vaca', 'kg', 1), ('201', 'Traseiro Boi Capão', 'kg', 1),
      ('1000', 'Patinho', 'kg', 1);
    CREATE TABLE cad_produtos (codigo TEXT, unidade TEXT, peso_padrao REAL, atualizado_em TEXT);
    INSERT INTO cad_produtos VALUES ('205', 'kg', 1, 'antes')`);
  assert.equal(pecasSoEmKg(db).length, 2);
  assert.equal(converterPecasSoEmKg(db), 2);
  const linhas = db.prepare('SELECT codigo, unidade, peso FROM emissor_produtos ORDER BY codigo').all().map((l) => ({ ...l }));
  assert.deepEqual(linhas, [
    { codigo: '1000', unidade: 'kg', peso: 1 },
    { codigo: '201', unidade: 'pç', peso: 70 },
    { codigo: '205', unidade: 'pç', peso: 45 },
  ]);
  const cad = { ...db.prepare('SELECT unidade, peso_padrao FROM cad_produtos').get() };
  assert.deepEqual(cad, { unidade: 'pç', peso_padrao: 45 });
  assert.equal(converterPecasSoEmKg(db), 0);
});
