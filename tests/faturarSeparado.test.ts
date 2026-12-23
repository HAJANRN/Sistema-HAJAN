import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { dividirFaturamento } from '../src/montagem/faturarSeparado.ts';
import { regraDeSeparacao } from '../src/montagem/regrasClientes.ts';
import { ehPontaDeAgulha } from '../src/montagem/semFralda.ts';

const s = await import('../server/montagem/regrasClientesPcs.js' as string);

const CD = 'CD EXEMPLO (10)';
const MATRIZ = 'MATRIZ EXEMPLO (20)';
const LOJA = 'LOJA EXEMPLO (30)';
const itens = ['dianteiro', 'agulha', 'traseiro'];
const ehAgulha = (item: string) => item === 'agulha';

test('dianteiro e traseiro vão num lugar e a ponta de agulha em outro, ambos com remessa para a loja', () => {
  const r = dividirFaturamento(itens, LOJA, { fatQuartos: CD, fatAgulha: MATRIZ }, ehAgulha);
  assert.deepEqual(r, [
    { cliente: CD, destino: LOJA, operacao: 3, produtos: ['dianteiro', 'traseiro'] },
    { cliente: MATRIZ, destino: LOJA, operacao: 3, produtos: ['agulha'] },
  ]);
});

test('lugar vazio fatura na própria loja, em operação 9', () => {
  const r = dividirFaturamento(itens, LOJA, { fatQuartos: '', fatAgulha: MATRIZ }, ehAgulha);
  assert.deepEqual(r[0], { cliente: LOJA, destino: '', operacao: 9, produtos: ['dianteiro', 'traseiro'] });
  assert.equal(r[1].cliente, MATRIZ);
});

test('sai uma entrega só quando há um grupo de produto ou o lugar é o mesmo', () => {
  assert.equal(dividirFaturamento(['agulha'], LOJA, { fatQuartos: CD, fatAgulha: MATRIZ }, ehAgulha).length, 1);
  const juntos = dividirFaturamento(itens, LOJA, { fatQuartos: LOJA, fatAgulha: '' }, ehAgulha);
  assert.equal(juntos.length, 1);
  assert.equal(juntos[0].produtos.length, 3);
});

test('ponta de agulha com osso é reconhecida, com ou sem fralda; caixa desossada não', () => {
  const catalogo = [
    { codigo: '367630', descricao: 'P. Agulha Boi S/ Fralda', unidade: 'kg', peso: 1, categoria: 'PÇS' },
    { codigo: '366081', descricao: 'P. Agulha Vaca Casada', unidade: 'pç', peso: 11.6, categoria: 'PÇS' },
    { codigo: '2056', descricao: 'P. Agulha S/ Osso Congelado', unidade: 'kg', peso: 1, categoria: 'CXS' },
    { codigo: '358723', descricao: 'Dianteiro Boi Casado', unidade: 'pç', peso: 60, categoria: 'PÇS' },
  ];
  const eh = (codigo: string) => ehPontaDeAgulha({ codigo } as never, catalogo);
  assert.deepEqual(['367630', '366081', '2056', '358723'].map(eh), [true, true, false, false]);
});

test('a tabela que já existe ganha as colunas novas e guarda os dois lugares', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE pcs_regras_clientes (id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, chave TEXT NOT NULL UNIQUE,
    sem_fralda INTEGER NOT NULL, qtd_fixa INTEGER NOT NULL, atualizado_por TEXT, atualizado_em TEXT NOT NULL);
    INSERT INTO pcs_regras_clientes (nome, chave, sem_fralda, qtd_fixa, atualizado_em) VALUES ('ANTIGA', 'ANTIGA', 1, 0, '2026-12-01');`);
  s.prepararRegras(db);
  s.prepararRegras(db);
  assert.equal(s.listarRegras(db)[0].separaAgulha, false);

  const nova = s.criarRegra({ nome: 'loja exemplo', separaAgulha: true, fatQuartos: CD, fatAgulha: '' }, 'teste', db);
  assert.equal(nova.fatQuartos, CD);
  assert.equal(regraDeSeparacao(s.listarRegras(db), LOJA)?.id, nova.id);
  assert.equal(regraDeSeparacao(s.listarRegras(db), 'ANTIGA'), undefined);
  assert.throws(() => s.criarRegra({ nome: 'outra loja', separaAgulha: true }, 'teste', db), /lugares diferentes/);
});

test('o costume da loja junta as duas entregas do mesmo pedido', async () => {
  const { costumePorLoja, chaveCliente } = await import('../server/montagem/montagemPcs.js' as string);
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE emissor_produtos (codigo TEXT, categoria TEXT);
    CREATE TABLE emissor_pedidos_clonagem (numero TEXT, criado_em TEXT, payload TEXT);
    INSERT INTO emissor_produtos VALUES ('1', 'PÇS'), ('2', 'PÇS');`);
  const entrega = (cliente: string, codigo: string) => ({ cliente, destino: LOJA, operacao: 3, produtos: [{ codigo }] });
  db.prepare('INSERT INTO emissor_pedidos_clonagem VALUES (?, ?, ?)').run('9', '2026-12-23', JSON.stringify({ entregas: [entrega(CD, '1'), entrega(MATRIZ, '2')] }));
  assert.deepEqual(costumePorLoja(db)[chaveCliente(LOJA)].codigos, ['1', '2']);
});
