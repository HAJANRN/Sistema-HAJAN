import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { aplicarAoClone, aplicarNosPedidos, clonesEmAndamento } from '../server/cadastros/cadastroNosPedidos.js';
import { salvarCadastroDoPedido, trocarAgentes } from '../server/cadastros/cadastroPedido.js';

const ANTES = { descricao: 'P. Agulha', unidade: 'pç', peso: 15, categoria: 'PÇS' };
const DEPOIS = { descricao: 'P. Agulha S/ Fralda', unidade: 'pç', peso: 12, categoria: 'PÇS' };
const produto = (extra = {}) => ({ codigo: '367630', descricao: 'P. Agulha', qtd: 10, unidade: 'pç', peso: 15, preco: 19, prazo: '21 dias', ...extra });
const clone = (produtos: object[], numero = '3900') => ({
  numero,
  unidade: 'TCM - TUCUMÃ',
  data_entrega: '2099-01-01',
  entregas: [{ cliente: 'MIRASSOL ATACADO (4053165)', destino: '', operacao: 3, produtos }],
});
const mudancaProduto = { tipo: 'produto', codigo: '367630', nome: 'x', antes: ANTES, depois: DEPOIS };

test('linha que usava o valor antigo do produto passa para o novo', () => {
  const { clone: novo, trocas, usa } = aplicarAoClone(clone([produto()]), mudancaProduto);
  assert.equal(usa, true);
  assert.equal(novo.entregas[0].produtos[0].peso, 12);
  assert.equal(novo.entregas[0].produtos[0].descricao, 'P. Agulha S/ Fralda');
  assert.deepEqual(trocas.map((t) => t.campo).sort(), ['descricao', 'peso']);
});

test('peso digitado à mão no pedido não é sobrescrito', () => {
  const { clone: novo } = aplicarAoClone(clone([produto({ peso: 14 })]), mudancaProduto);
  assert.equal(novo.entregas[0].produtos[0].peso, 14);
});

test('produto em kg usa peso 1 e acompanha a troca de unidade', () => {
  const kg = { ...mudancaProduto, antes: { ...ANTES, unidade: 'kg', peso: 1 }, depois: { ...DEPOIS, unidade: 'cx', peso: 20 } };
  const { clone: novo } = aplicarAoClone(clone([produto({ unidade: 'kg', peso: 1 })]), kg);
  assert.equal(novo.entregas[0].produtos[0].unidade, 'cx');
  assert.equal(novo.entregas[0].produtos[0].peso, 20);
});

test('outro produto do pedido não é tocado, e pedido sem o produto não conta', () => {
  const outro = clone([produto({ codigo: '999', descricao: 'OUTRO' })]);
  const resultado = aplicarAoClone(outro, mudancaProduto);
  assert.equal(resultado.usa, false);
  assert.equal(resultado.clone, outro);
});

test('prazo do cliente só troca nas linhas que usavam o prazo antigo', () => {
  const mudanca = { tipo: 'cliente', codigo: '4053165', nome: 'MIRASSOL ATACADO (4053165)', antes: { prazo_padrao: '21 dias' }, depois: { prazo_padrao: '21/28/35 dias' } };
  const { clone: novo, usa } = aplicarAoClone(clone([produto(), produto({ codigo: '2', prazo: '45 dias' })]), mudanca);
  assert.equal(usa, true);
  assert.deepEqual(novo.entregas[0].produtos.map((p: { prazo: string }) => p.prazo), ['21/28/35 dias', '45 dias']);
});

function banco() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE emissor_pedidos_clonagem (
      numero TEXT NOT NULL, categoria TEXT NOT NULL, criado_em TEXT, payload TEXT NOT NULL,
      PRIMARY KEY (numero, categoria));
    CREATE TABLE orders (id TEXT PRIMARY KEY, number INTEGER, type TEXT, source_file TEXT);
    CREATE TABLE deliveries (order_id TEXT, seq INTEGER, status TEXT);
    CREATE TABLE emissor_produtos (codigo TEXT, descricao TEXT, unidade TEXT, peso REAL, categoria TEXT);
  `);
  return db;
}
function emitir(db: DatabaseSync, numero: string, situacao: string) {
  db.prepare('INSERT INTO emissor_pedidos_clonagem VALUES (?, ?, ?, ?)')
    .run(numero, 'CXS', '2026-12-11', JSON.stringify({ ...clone([produto()], numero), categoria: 'CXS' }));
  db.prepare('INSERT INTO orders VALUES (?, ?, ?, NULL)').run(`cxs-${numero}`, Number(numero), 'CXS');
  db.prepare('INSERT INTO deliveries VALUES (?, 1, ?)').run(`cxs-${numero}`, situacao);
}
const agentes = () => {
  const chamadas: string[] = [];
  return {
    chamadas,
    agir: {
      backup: () => chamadas.push('backup'),
      sincronizar: async (c: { numero: string }) => void chamadas.push(`carga ${c.numero}`),
      regerar: async (c: { numero: string }) => void chamadas.push(`pdf ${c.numero}`),
    },
  };
};

test('pedido em andamento é refeito e o encerrado fica como saiu', async () => {
  const db = banco();
  emitir(db, '3901', 'pendente');
  emitir(db, '3902', 'entregue');
  const { agir, chamadas } = agentes();

  const { numeros } = await aplicarNosPedidos(db, mudancaProduto, agir);

  assert.deepEqual(numeros, ['3901']);
  assert.deepEqual(chamadas, ['backup', 'carga 3901', 'pdf 3901']);
  const peso = (n: string) => JSON.parse((db.prepare('SELECT payload FROM emissor_pedidos_clonagem WHERE numero = ?').get(n) as { payload: string }).payload).entregas[0].produtos[0].peso;
  assert.equal(peso('3901'), 12);
  assert.equal(peso('3902'), 15);
  const historico = db.prepare('SELECT numero, campo, de, para, resultado FROM pedidos_historico_cadastro ORDER BY campo').all();
  assert.deepEqual(historico.map((h) => [h.numero, h.campo, h.de, h.para, h.resultado]), [
    ['3901', 'descricao', 'P. Agulha', 'P. Agulha S/ Fralda', 'atualizado'],
    ['3901', 'peso', '15', '12', 'atualizado'],
  ]);
});

test('mesmo número em duas categorias não mistura o status de Cargas', () => {
  const db = banco();
  for (const [categoria, status] of [['CHQ', 'entregue'], ['SPG', 'pendente']]) {
    const numero = '3906';
    const id = `${categoria.toLowerCase()}-${numero}`;
    db.prepare('INSERT INTO emissor_pedidos_clonagem VALUES (?, ?, ?, ?)')
      .run(numero, categoria, '2026-12-11', JSON.stringify({ ...clone([produto()], numero), categoria }));
    db.prepare('INSERT INTO orders VALUES (?, ?, ?, NULL)').run(id, Number(numero), categoria);
    db.prepare('INSERT INTO deliveries VALUES (?, 1, ?)').run(id, status);
  }

  assert.deepEqual(clonesEmAndamento(db).map((pedido) => pedido.categoria), ['SPG']);
  db.close();
});

test('falha ao refazer o PDF fica no histórico e não derruba os outros pedidos', async () => {
  const db = banco();
  emitir(db, '3903', 'pendente');
  emitir(db, '3904', 'em_rota');
  const { agir, chamadas } = agentes();
  const original = agir.regerar;
  agir.regerar = async (c) => {
    if (c.numero === '3903') throw new Error('disco cheio');
    return original(c);
  };

  const { avisos } = await aplicarNosPedidos(db, mudancaProduto, agir);

  assert.equal(avisos.length, 1);
  assert.ok(chamadas.includes('pdf 3904'));
  const erro = db.prepare("SELECT resultado FROM pedidos_historico_cadastro WHERE numero = '3903' LIMIT 1").get() as { resultado: string };
  assert.match(erro.resultado, /disco cheio/);
});

test('salvar o cadastro do pedido aciona os pedidos em andamento', async () => {
  const db = banco();
  db.prepare("INSERT INTO emissor_produtos VALUES ('367630', 'P. Agulha', 'pç', 15, 'PÇS')").run();
  emitir(db, '3905', 'pendente');
  const { agir, chamadas } = agentes();
  const pronto = new Promise<void>((resolver) => {
    const regerar = agir.regerar;
    agir.regerar = async (c) => {
      await regerar(c);
      resolver();
    };
  });
  trocarAgentes(async () => agir);

  salvarCadastroDoPedido(db, 'produto', '367630', { peso: 12 });
  await pronto;

  assert.ok(chamadas.includes('pdf 3905'));
});
