import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import {
  atualizar,
  cnpjValido,
  cpfValido,
  criar,
  importarDadosExistentes,
  inativar,
  lerEsc,
  listar,
  normalizarPlaca,
  obter,
  prepararCadastros,
  resumoCadastros,
} from '../server/cadastros/cadastros.js';
import { reaplicarAjustes } from '../server/cadastros/cadastroPedido.js';
import { conciliarCadastros } from '../server/cadastros/cadastroParaPedido.js';

/** Banco com as tabelas de origem do Emissor e dos pedidos, só com dados fictícios. */
function bancoDeOrigem() {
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
  cliente.run('100', 'MERCADO EXEMPLO MATRIZ (100)', '11.222.333/0001-81', '28 dias', 'Natal', 'RN', '', '', '100');
  cliente.run('101', 'MERCADO EXEMPLO FILIAL (101)', '11.444.777/0001-61', '28 dias', 'Parnamirim', 'RN', '', '', '100');
  cliente.run('200', 'PADARIA MODELO (200)', '', '07 dias', 'CIDADE', 'XX', '', '', '');
  cliente.run('0', 'ESC JBS Natal - Rep Fulano (0)', '', '', 'CIDADE', 'RN', '', '', '');
  cliente.run('0', 'ESC JBS SE (0)', '', '', 'CIDADE', 'SE', '', '', '');
  db.prepare('INSERT INTO emissor_limites_clientes VALUES (?,?,?,?)').run('100', 'GRUPO EXEMPLO', 50000, 1000);
  const produto = db.prepare('INSERT INTO emissor_produtos VALUES (?,?,?,?,?,?,?,?,?,?)');
  produto.run('9001', 'CORTE EXEMPLO', '', 'kg', 20, 'CORTE EXEMPLO CONG CX 20KG', 'Congelado', 'F', 'MARCA X', 'cxs');
  produto.run('9002', 'OUTRO CORTE', '', 'kg', 0, '', 'RESFRIADO', 'S', '', '');
  db.prepare('INSERT INTO emissor_unidades_carregamento VALUES (?,?,?)').run('AAA', 'PLANTA EXEMPLO', 'N');
  db.prepare('INSERT INTO orders VALUES (?,?,?)').run('o1', 'AAA', '2026-11-01');
  db.prepare('INSERT INTO orders VALUES (?,?,?)').run('o2', 'BBB', '2026-11-02');
  db.prepare('INSERT INTO deliveries VALUES (?,?,?,?,?)').run('o1', 1, 'MERCADO EXEMPLO', 'Natal', 'RN');
  db.prepare('INSERT INTO deliveries VALUES (?,?,?,?,?)').run('o1', 2, 'ESC JBS SE', 'Aracaju', 'SE');
  return prepararCadastros(db);
}

test('validadores de documento e placa', () => {
  assert.equal(cnpjValido('11.222.333/0001-81'), true);
  assert.equal(cnpjValido('11.222.333/0001-82'), false);
  assert.equal(cnpjValido('11111111111111'), false);
  assert.equal(cpfValido('529.982.247-25'), true);
  assert.equal(cpfValido('529.982.247-26'), false);
  assert.equal(normalizarPlaca('abc-1d23'), 'ABC1D23');
  assert.equal(normalizarPlaca('abc1234'), 'ABC1234');
  assert.equal(normalizarPlaca('ab1234'), null);
});

test('nome do ESC vira praça e vendedor', () => {
  assert.deepEqual(lerEsc('ESC JBS Natal - Rep Fulano (0)'), { praca: 'JBS Natal', nome: 'Fulano' });
  assert.deepEqual(lerEsc('ESC FORTALEZA - Sr Beltrano (0)'), { praca: 'FORTALEZA', nome: 'Beltrano' });
  assert.deepEqual(lerEsc('ESC JBS SE (0)'), { praca: 'JBS SE', nome: 'ESC JBS SE' });
});

test('carga usa só o que existe nas fontes e não duplica', () => {
  const db = bancoDeOrigem();
  const primeira = importarDadosExistentes(db, '2026-12-03T00:00:00Z');
  assert.deepEqual(primeira, { unidades: 1, produtos: 2, vendedores: 2, clientes: 2, lojas: 3, rotas: 2, atualizados: 0 });
  assert.deepEqual(importarDadosExistentes(db), { unidades: 0, produtos: 0, vendedores: 0, clientes: 0, lojas: 0, rotas: 0, atualizados: 0 });

  const grupo = listar('clientes', { q: 'grupo exemplo' }, db).itens[0];
  assert.equal(grupo.codigo, '100');
  assert.equal(grupo.limite_credito, 50000);
  assert.equal(grupo.lojas_ativas, 2);
  assert.equal(grupo.regime_tributario, null); // sem fonte: fica vazio
  const completo = obter('clientes', grupo.id, db);
  assert.deepEqual(
    completo.lojas.map((loja: { nome: string; cnpj: string | null }) => [loja.nome, loja.cnpj]),
    [
      ['MERCADO EXEMPLO FILIAL', '11.444.777/0001-61'],
      ['MERCADO EXEMPLO MATRIZ', '11.222.333/0001-81'],
    ],
  );

  // "CIDADE" e UF inválida do Emissor não viram dado
  const padaria = listar('lojas', { q: 'padaria' }, db).itens[0];
  assert.equal(padaria.cidade, null);
  assert.equal(padaria.uf, null);
  assert.equal(padaria.cnpj, null);

  const produto = listar('produtos', { q: '9001' }, db).itens[0];
  assert.equal(produto.categoria, 'CXS');
  assert.equal(produto.estado_fisico, 'CONGELADO');
  assert.equal(listar('produtos', { q: '9002' }, db).itens[0].peso_padrao, null);

  const rotas = listar('rotas', {}, db).itens;
  assert.deepEqual(
    rotas.map((r: { codigo: string; unidade_id: number | null; pedidos: number; cidades: number }) => [r.codigo, r.unidade_id != null, r.pedidos, r.cidades]),
    [
      ['AAA', true, 1, 1],
      ['BBB', false, 1, 0],
    ],
  );
  assert.equal(resumoCadastros(db).transportadoras, 0);
});

test('carga atualiza produto importado quando o Emissor muda', () => {
  const db = bancoDeOrigem();
  importarDadosExistentes(db);
  db.prepare("UPDATE emissor_produtos SET descricao = 'CORTE RENOVADO', unidade = 'pç', peso = 18, categoria = 'PÇS' WHERE codigo = '9001'").run();

  const resultado = importarDadosExistentes(db);
  assert.equal(resultado.atualizados, 1);
  const produto = listar('produtos', { q: '9001' }, db).itens[0];
  assert.equal(produto.descricao, 'CORTE RENOVADO');
  assert.equal(produto.unidade, 'pç');
  assert.equal(produto.peso_padrao, 18);
  assert.equal(produto.categoria, 'PÇS');
});

test('edição não é desfeita por uma nova carga', () => {
  const db = bancoDeOrigem();
  importarDadosExistentes(db);
  const unidade = listar('unidades', {}, db).itens[0];
  atualizar('unidades', unidade.id, { nome: 'PLANTA RENOMEADA', uf: 'pa' }, db);
  importarDadosExistentes(db);
  const depois = obter('unidades', unidade.id, db);
  assert.equal(depois.nome, 'PLANTA RENOMEADA');
  assert.equal(depois.uf, 'PA');
  assert.equal(listar('unidades', {}, db).total, 1);
});

test('criar, validar, impedir repetição e inativar', () => {
  const db = bancoDeOrigem();
  assert.throws(() => criar('transportadoras', { cnpj: '11222333000181' }, db), /obrigatório/);
  assert.throws(() => criar('transportadoras', { nome: 'T', cnpj: '11222333000182' }, db), /CNPJ inválido/);
  const transportadora = criar('transportadoras', { nome: 'Transportes Exemplo', cnpj: '11222333000181', uf: 'rn' }, db);
  assert.equal(transportadora.cnpj, '11.222.333/0001-81');
  assert.equal(transportadora.origem, 'manual');
  assert.throws(() => criar('transportadoras', { nome: 'Outra', cnpj: '11.222.333/0001-81' }, db), /já está em outro cadastro/);

  assert.throws(() => criar('motoristas', { nome: 'M', transportadora_id: 999 }, db), /não encontrado/);
  const motorista = criar(
    'motoristas',
    { nome: 'Motorista Exemplo', cpf: '52998224725', transportadora_id: transportadora.id, placa_padrao: 'abc1d23', cnh_validade: '2027-05-10' },
    db,
  );
  assert.equal(motorista.cpf, '529.982.247-25');
  assert.equal(motorista.placa_padrao, 'ABC1D23');
  assert.throws(() => atualizar('motoristas', motorista.id, { cnh_validade: '10/05/2027' }, db), /data inválida/);

  inativar('motoristas', motorista.id, db);
  assert.equal(listar('motoristas', {}, db).total, 0);
  assert.equal(listar('motoristas', { ativos: 'nao' }, db).total, 1);
  atualizar('motoristas', motorista.id, { ativo: true }, db);
  assert.equal(listar('motoristas', {}, db).total, 1);

  const categoria = criar('categorias_preco', { nome: 'Tabela A' }, db);
  importarDadosExistentes(db);
  const cliente = listar('clientes', { q: 'padaria' }, db).itens[0];
  const comCategoria = atualizar(
    'clientes',
    cliente.id,
    { categoria_preco_id: categoria.id, regime_tributario: 'simples', substituicao_tributaria: false },
    db,
  );
  assert.equal(comCategoria.categoria_preco_id, categoria.id);
  assert.equal(comCategoria.substituicao_tributaria, 0);
  assert.throws(() => atualizar('clientes', cliente.id, { regime_tributario: 'outro' }, db), /valor inválido/);
  assert.throws(() => listar('inexistente', {}, db), /cadastro desconhecido/);
});

test('busca ignora curingas digitados', () => {
  const db = bancoDeOrigem();
  importarDadosExistentes(db);
  assert.equal(listar('produtos', { q: '%' }, db).total, 0);
  assert.equal(listar('produtos', { q: 'corte exemplo' }, db).total, 1);
});

const lojaDe = (db: DatabaseSync, nome: string) =>
  db.prepare('SELECT * FROM cad_clientes_lojas WHERE nome = ?').get(nome) as Record<string, any>;
const doPedido = (db: DatabaseSync, nome: string) => ({
  ...(db.prepare('SELECT prazo_padrao, cnpj, cidade, uf FROM emissor_clientes WHERE nome_formatado = ?').get(nome) as object),
}) as Record<string, string>;

test('editar a loja no Cadastros leva o prazo ao pedido e sobrevive à importação', () => {
  const db = bancoDeOrigem();
  importarDadosExistentes(db);
  const loja = lojaDe(db, 'MERCADO EXEMPLO MATRIZ');

  atualizar('lojas', loja.id, { prazo_padrao: '21/28/35 dias', cidade: 'Macaíba' }, db);

  const depois = doPedido(db, 'MERCADO EXEMPLO MATRIZ (100)');
  assert.equal(depois.prazo_padrao, '21/28/35 dias');
  assert.equal(depois.cidade, 'Macaíba');

  // a importação das planilhas regrava o valor antigo e reaplica os ajustes
  db.prepare("UPDATE emissor_clientes SET prazo_padrao = '28 dias' WHERE codigo = '100'").run();
  reaplicarAjustes(db);
  assert.equal(doPedido(db, 'MERCADO EXEMPLO MATRIZ (100)').prazo_padrao, '21/28/35 dias');
});

test('só o campo alterado vai para o pedido, mesmo com o formulário inteiro', () => {
  const db = bancoDeOrigem();
  importarDadosExistentes(db);
  db.prepare("UPDATE emissor_clientes SET prazo_padrao = '14 dias' WHERE codigo = '101'").run();
  const loja = lojaDe(db, 'MERCADO EXEMPLO FILIAL');

  atualizar('lojas', loja.id, { prazo_padrao: loja.prazo_padrao, cidade: 'Extremoz' }, db);

  const depois = doPedido(db, 'MERCADO EXEMPLO FILIAL (101)');
  assert.equal(depois.cidade, 'Extremoz');
  assert.equal(depois.prazo_padrao, '14 dias');
});

test('código 0 é de vários clientes: editar a loja não mexe em nenhum deles', () => {
  const db = bancoDeOrigem();
  importarDadosExistentes(db);
  const cliente = db.prepare('SELECT id FROM cad_clientes LIMIT 1').get() as { id: number };
  const loja = criar('lojas', { cliente_id: cliente.id, codigo: '0', nome: 'ESC TESTE' }, db) as { id: number };
  atualizar('lojas', loja.id, { prazo_padrao: '99 dias' }, db);
  const afetados = db.prepare("SELECT count(*) AS n FROM emissor_clientes WHERE prazo_padrao = '99 dias'").get() as { n: number };
  assert.equal(afetados.n, 0);
});

const produtoDoPedido = (db: DatabaseSync, codigo: string) => ({
  ...(db.prepare('SELECT descricao, unidade, peso, categoria FROM emissor_produtos WHERE codigo = ?').get(codigo) as object),
}) as Record<string, unknown>;

test('editar o produto no Cadastros leva descrição, unidade, peso e categoria ao pedido', () => {
  const db = bancoDeOrigem();
  importarDadosExistentes(db);
  const { id } = db.prepare("SELECT id FROM cad_produtos WHERE codigo = '9001'").get() as { id: number };

  atualizar('produtos', id, { descricao: 'CORTE NOVO', unidade: 'pç', peso_padrao: 17.5, categoria: 'PÇS' }, db);

  assert.deepEqual(produtoDoPedido(db, '9001'), { descricao: 'CORTE NOVO', unidade: 'pç', peso: 17.5, categoria: 'PÇS' });
  db.prepare("UPDATE emissor_produtos SET peso = 20 WHERE codigo = '9001'").run();
  reaplicarAjustes(db);
  assert.equal(produtoDoPedido(db, '9001').peso, 17.5);
});

test('peso zerado no Cadastros não apaga o peso usado no pedido', () => {
  const db = bancoDeOrigem();
  importarDadosExistentes(db);
  const { id } = db.prepare("SELECT id FROM cad_produtos WHERE codigo = '9001'").get() as { id: number };

  atualizar('produtos', id, { peso_padrao: 0, descricao: 'CORTE SEM PESO' }, db);

  const depois = produtoDoPedido(db, '9001');
  assert.equal(depois.peso, 20);
  assert.equal(depois.descricao, 'CORTE SEM PESO');
});

/** Simula a importação das planilhas: apaga e recria emissor_* e reaplica o que é do Cadastros. */
function reimportar(db: DatabaseSync) {
  db.exec('DELETE FROM emissor_clientes; DELETE FROM emissor_produtos; DELETE FROM emissor_unidades_carregamento');
  const cliente = db.prepare('INSERT INTO emissor_clientes VALUES (?,?,?,?,?,?,?,?,?)');
  cliente.run('100', 'MERCADO EXEMPLO MATRIZ (100)', '11.222.333/0001-81', '28 dias', 'Natal', 'RN', '', '', '100');
  cliente.run('101', 'MERCADO EXEMPLO FILIAL (101)', '11.444.777/0001-61', '28 dias', 'Parnamirim', 'RN', '', '', '100');
  cliente.run('0', 'ESC JBS SE (0)', '', '', 'CIDADE', 'SE', '', '', '');
  db.prepare("INSERT INTO emissor_produtos (codigo, descricao, unidade, peso, categoria) VALUES ('9001','CORTE EXEMPLO','kg',20,'cxs')").run();
  db.prepare("INSERT INTO emissor_unidades_carregamento VALUES ('AAA','PLANTA EXEMPLO','N')").run();
  reaplicarAjustes(db);
  conciliarCadastros(db);
}
const nomesDoPedido = (db: DatabaseSync, tabela: string, coluna: string) =>
  (db.prepare(`SELECT ${coluna} AS v FROM ${tabela} ORDER BY 1`).all() as { v: string }[]).map((l) => l.v);

test('loja criada no Cadastros aparece no pedido e sobrevive à importação', () => {
  const db = bancoDeOrigem();
  importarDadosExistentes(db);
  const grupo = db.prepare('SELECT id, codigo FROM cad_clientes LIMIT 1').get() as { id: number; codigo: string };

  criar('lojas', { cliente_id: grupo.id, codigo: '555', nome: 'LOJA NOVA', prazo_padrao: '14 dias', cidade: 'Natal', uf: 'RN' }, db);
  assert.ok(nomesDoPedido(db, 'emissor_clientes', 'nome_formatado').includes('LOJA NOVA (555)'));
  assert.equal(doPedido(db, 'LOJA NOVA (555)').prazo_padrao, '14 dias');

  reimportar(db);
  assert.ok(nomesDoPedido(db, 'emissor_clientes', 'nome_formatado').includes('LOJA NOVA (555)'));
});

test('loja sem código não entra no pedido', () => {
  const db = bancoDeOrigem();
  importarDadosExistentes(db);
  const grupo = db.prepare('SELECT id FROM cad_clientes LIMIT 1').get() as { id: number };
  criar('lojas', { cliente_id: grupo.id, nome: 'SEM CODIGO' }, db);
  assert.ok(!nomesDoPedido(db, 'emissor_clientes', 'nome_formatado').some((n) => n.includes('SEM CODIGO')));
});

test('loja excluída sai do pedido, não volta na importação e volta ao reativar', () => {
  const db = bancoDeOrigem();
  importarDadosExistentes(db);
  const loja = lojaDe(db, 'MERCADO EXEMPLO FILIAL');

  inativar('lojas', loja.id, db);
  assert.ok(!nomesDoPedido(db, 'emissor_clientes', 'codigo').includes('101'));
  reimportar(db);
  assert.ok(!nomesDoPedido(db, 'emissor_clientes', 'codigo').includes('101'));

  atualizar('lojas', loja.id, { ativo: true }, db);
  assert.ok(nomesDoPedido(db, 'emissor_clientes', 'codigo').includes('101'));
});

test('importação não recoloca no pedido o que a planilha deixou de trazer', () => {
  const db = bancoDeOrigem();
  importarDadosExistentes(db);
  db.exec("DELETE FROM emissor_clientes WHERE codigo = '200'");
  conciliarCadastros(db);
  assert.ok(!nomesDoPedido(db, 'emissor_clientes', 'codigo').includes('200'));
});

test('produto e unidade criados ou excluídos no Cadastros valem no pedido', () => {
  const db = bancoDeOrigem();
  importarDadosExistentes(db);

  const produto = criar('produtos', { codigo: '7777', descricao: 'PRODUTO NOVO', unidade: 'cx', peso_padrao: 20, categoria: 'CXS' }, db) as { id: number };
  assert.ok(nomesDoPedido(db, 'emissor_produtos', 'codigo').includes('7777'));
  assert.equal(produtoDoPedido(db, '7777').peso, 20);
  reimportar(db);
  assert.ok(nomesDoPedido(db, 'emissor_produtos', 'codigo').includes('7777'));

  inativar('produtos', produto.id, db);
  assert.ok(!nomesDoPedido(db, 'emissor_produtos', 'codigo').includes('7777'));

  const unidade = criar('unidades', { sigla: 'ZZZ', nome: 'PLANTA NOVA' }, db) as { id: number };
  assert.ok(nomesDoPedido(db, 'emissor_unidades_carregamento', 'sigla').includes('ZZZ'));
  atualizar('unidades', unidade.id, { nome: 'PLANTA RENOMEADA' }, db);
  assert.ok(nomesDoPedido(db, 'emissor_unidades_carregamento', 'nome').includes('PLANTA RENOMEADA'));
  inativar('unidades', unidade.id, db);
  assert.ok(!nomesDoPedido(db, 'emissor_unidades_carregamento', 'sigla').includes('ZZZ'));
});

test('clientes de código 0 (SEM DESTINO e ESC) ficam fora da conciliação', () => {
  const db = bancoDeOrigem();
  importarDadosExistentes(db);
  const antes = nomesDoPedido(db, 'emissor_clientes', 'nome_formatado');
  conciliarCadastros(db);
  assert.deepEqual(nomesDoPedido(db, 'emissor_clientes', 'nome_formatado'), antes);
});
