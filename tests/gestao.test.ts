import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { PDFParse } from 'pdf-parse';
import XLSX from 'xlsx';
import { montarApi } from './helpers.ts';

const api = await montarApi();
after(() => api.fechar());

const { initStore } = await import('../server/base/store.js' as string);
initStore();
const cargas = await import('../server/cargas/gestaoCargas.js' as string);
const cadastro = await import('../server/cadastros/cadastroPedido.js' as string);
const { podeAcessarApi } = await import('../server/usuarios/equipes.js' as string);

const produto = (categoria: string) => ({ codigo: `T-${categoria}`, descricao: 'TESTE', qtd: 2, unidade: 'cx', peso: 10, preco: 5, prazo: '7', categoria });
const corpo = (numero: string, categoria = 'PÇS', over: Record<string, unknown> = {}) => ({
  numero,
  atencao: 'x',
  local: 'Natal',
  unidade: 'MRB - MATRIZ',
  dataEmissao: '2026-12-01',
  dataEmbarque: '2026-12-02',
  dataEntrega: '2026-12-05',
  entregas: [{ cliente: 'Cliente A', operacao: 9, destino: '', produtos: [produto(categoria)] }],
  ...over,
});

const consultar = (sql: string, ...valores: (string | number)[]) => {
  const db = new DatabaseSync(api.db, { readOnly: true });
  try {
    return db.prepare(sql).all(...valores) as Record<string, unknown>[];
  } finally {
    db.close();
  }
};
const categorias = (numero: string) => consultar('SELECT categoria FROM emissor_pedidos_semana WHERE numero = ? ORDER BY categoria', numero).map((l) => l.categoria);
const pdfsDe = (numero: string) => fs.readdirSync(api.pdfsLocal).filter((n) => n.includes(`nº ${numero} (`));
const enviar = (metodo: string, rota: string, dados?: unknown) =>
  fetch(`${api.url}${rota}`, { method: metodo, headers: { 'Content-Type': 'application/json' }, body: dados ? JSON.stringify(dados) : undefined });

test('número já usado só é regravado com a confirmação de substituir', async () => {
  assert.equal((await api.post('/api/emissor/pedidos', corpo('88001'))).status, 200);
  const recusado = await api.post('/api/emissor/pedidos', corpo('88001', 'CXS'));
  assert.equal(recusado.status, 409);
  assert.equal((await recusado.json()).existe, true);
  assert.deepEqual(categorias('88001'), ['PÇS']);
});

test('substituir troca categorias e tira o PDF antigo de circulação', async () => {
  const [antigo] = pdfsDe('88001');
  const resposta = await api.post('/api/emissor/pedidos', corpo('88001', 'CXS', { substituir: true, dataEmbarque: '2026-12-03' }));
  assert.equal(resposta.status, 200);
  assert.deepEqual(categorias('88001'), ['CXS']);
  assert.deepEqual(pdfsDe('88001'), [(await resposta.json()).arquivo]);
  assert.ok(fs.readdirSync(path.join(api.pdfsLocal, '_excluidos')).some((n) => n.endsWith(antigo)));
});

test('renumerar leva histórico, clone e PDF para o número novo', async () => {
  const resposta = await enviar('PATCH', '/api/gestao/emitidos/88001', { numero: '88002' });
  assert.equal(resposta.status, 200);
  assert.deepEqual(categorias('88001'), []);
  assert.deepEqual(categorias('88002'), ['CXS']);
  const [clone] = consultar('SELECT payload FROM emissor_pedidos_clonagem WHERE numero = ?', '88002');
  assert.equal(JSON.parse(clone.payload as string).numero, '88002');
  assert.equal(pdfsDe('88001').length, 0);
  assert.equal(pdfsDe('88002').length, 1);
  assert.ok(fs.existsSync(path.join(api.clones, '88002.json')));
  assert.ok(!fs.existsSync(path.join(api.clones, '88001.json')));
});

const textoDoPdf = async (numero: string) => {
  const parser = new PDFParse({ data: fs.readFileSync(path.join(api.pdfsLocal, pdfsDe(numero)[0])) });
  try {
    return (await parser.getText()).text;
  } finally {
    await parser.destroy();
  }
};

test('o PDF refeito ao renumerar é igual ao original, só muda o número', async () => {
  const pedido = corpo('88010', 'PÇS', {
    observacao: 'conferir',
    entregas: [
      { cliente: 'Cliente A', operacao: 3, destino: 'Cliente B', docaJbs: '1', produtos: [produto('PÇS'), produto('CXS')] },
      { cliente: 'ESC Natal', operacao: 9, destino: '', pesoManual: 120, produtos: [] },
    ],
  });
  assert.equal((await api.post('/api/emissor/pedidos', pedido)).status, 200);
  const antes = await textoDoPdf('88010');
  const nome = pdfsDe('88010')[0];
  assert.equal((await enviar('PATCH', '/api/gestao/emitidos/88010', { numero: '88011' })).status, 200);
  assert.equal(pdfsDe('88011')[0], nome.replace('88010', '88011'));
  assert.equal(await textoDoPdf('88011'), antes.replaceAll('88010', '88011'));
});

test('renumerar não passa por cima de outro pedido', async () => {
  assert.equal((await api.post('/api/emissor/pedidos', corpo('88003'))).status, 200);
  assert.equal((await enviar('PATCH', '/api/gestao/emitidos/88003', { numero: '88002' })).status, 409);
  assert.deepEqual(categorias('88002'), ['CXS']);
  assert.deepEqual(categorias('88003'), ['PÇS']);
});

test('excluir tira o pedido do histórico e guarda o PDF em _excluidos', async () => {
  assert.equal((await enviar('DELETE', '/api/gestao/emitidos/88003')).status, 200);
  assert.deepEqual(categorias('88003'), []);
  assert.equal(pdfsDe('88003').length, 0);
  assert.equal((await enviar('DELETE', '/api/gestao/emitidos/88003')).status, 404);
});

const criarCarga = (id: string, numero: number) => {
  const db = new DatabaseSync(api.db);
  db.prepare("INSERT INTO orders (id, type, number, revision, route, updated_at) VALUES (?, 'PCS', ?, 'R0', 'TST', 'x')").run(id, numero);
  db.prepare("INSERT INTO deliveries (order_id, seq, name, status) VALUES (?, 1, 'Loja', 'entregue')").run(id);
  db.close();
};

test('renumerar carga leva as entregas junto e a planilha antiga segue o número novo', () => {
  criarCarga('pcs-77001-r0-tst', 77001);
  const novo = cargas.renumerarCarga('pcs-77001-r0-tst', '77002');
  assert.equal(novo.id, 'pcs-77002-r0-tst');
  assert.deepEqual(consultar('SELECT order_id, status FROM deliveries WHERE order_id LIKE ?', 'pcs-7700%').map((l) => ({ ...l })), [
    { order_id: 'pcs-77002-r0-tst', status: 'entregue' },
  ]);
  const lido = cargas.ajusteDoArquivo({ id: 'pcs-77001-r0-tst', number: 77001 });
  assert.deepEqual(lido, { id: 'pcs-77002-r0-tst', number: 77002 });
});

test('carga excluída não volta, nem pela planilha do número antigo', () => {
  cargas.excluirCarga('pcs-77002-r0-tst');
  assert.equal(consultar('SELECT 1 FROM orders WHERE number IN (77001, 77002)').length, 0);
  assert.equal(cargas.ajusteDoArquivo({ id: 'pcs-77001-r0-tst' }), null);
  assert.equal(cargas.ajusteDoArquivo({ id: 'pcs-77002-r0-tst' }), null);
});

test('voltar ao número original desfaz o desvio', () => {
  criarCarga('pcs-77010-r0-tst', 77010);
  cargas.renumerarCarga('pcs-77010-r0-tst', '77011');
  cargas.renumerarCarga('pcs-77011-r0-tst', '77010');
  assert.equal(cargas.ajusteDoArquivo({ id: 'pcs-77010-r0-tst', number: 77010 }).id, 'pcs-77010-r0-tst');
});

test('cadastro alterado pelo pop-up continua depois de reimportar a planilha', () => {
  const db = new DatabaseSync(api.db);
  db.prepare("INSERT INTO emissor_clientes (codigo, nome_formatado, prazo_padrao) VALUES ('T999', 'TESTE (T999)', '7')").run();
  assert.equal(cadastro.salvarCadastroDoPedido(db, 'cliente', 'T999', { prazo_padrao: '21' }).prazo_padrao, '21');
  db.prepare("UPDATE emissor_clientes SET prazo_padrao = '7' WHERE codigo = 'T999'").run();
  cadastro.reaplicarAjustes(db);
  assert.equal(cadastro.lerCadastroDoPedido(db, 'cliente', 'T999').prazo_padrao, '21');
  assert.throws(() => cadastro.salvarCadastroDoPedido(db, 'cliente', 'NAO', {}), /não está no cadastro/);
  db.close();
});

test('só Administração e TI usam as rotas de gestão', () => {
  for (const papel of ['logistica', 'vendas']) {
    assert.equal(podeAcessarApi(papel, 'DELETE', '/gestao/emitidos/1'), false);
    assert.equal(podeAcessarApi(papel, 'PATCH', '/Gestao//cargas/x/'), false);
  }
  assert.equal(podeAcessarApi('ti', 'DELETE', '/gestao/emitidos/1'), true);
});

// o caminho real: o escritório envia a planilha de novo e o importador a lê
const planilha = (numero: number) => {
  const pasta = fs.mkdtempSync(path.join(api.dir, 'planilha-'));
  const arquivo = path.join(pasta, `2026-12- 2 Pedido HAJAN CXS nº${numero} - R0 MRB.xlsx`);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[`Pedido HAJAN CXS nº ${numero} - R0 MRB`], [1, 'CLIENTE TESTE (123456)', 10]]), 'P');
  XLSX.writeFile(wb, arquivo);
  return arquivo;
};

test('planilha reenviada não traz de volta pedido excluído nem o número antigo', async () => {
  const { ingestFile } = await import('../server/base/importer.js' as string);
  const numeros = () => consultar('SELECT number FROM orders WHERE number IN (66001, 66002)').map((l) => l.number);
  const arquivo = planilha(66001);
  await ingestFile(arquivo, 'xlsx', { force: true });
  assert.deepEqual(numeros(), [66001]);
  const [{ id }] = consultar('SELECT id FROM orders WHERE number = 66001');
  const novo = cargas.renumerarCarga(id, '66002');
  await ingestFile(arquivo, 'xlsx', { force: true });
  assert.deepEqual(numeros(), [66002]);
  cargas.excluirCarga(novo.id);
  await ingestFile(arquivo, 'xlsx', { force: true });
  assert.deepEqual(numeros(), []);
});

test('troca o cliente de uma entrega da carga, sem mexer no status', async () => {
  criarCarga('pcs-77050-r0-tst', 77050);
  const resposta = await enviar('PATCH', '/api/gestao/cargas/pcs-77050-r0-tst/entregas/1', { nome: '  Outra Loja Ltda ' });
  assert.equal(resposta.status, 200);
  assert.deepEqual(consultar('SELECT name, status FROM deliveries WHERE order_id = ?', 'pcs-77050-r0-tst').map((l) => ({ ...l })), [
    { name: 'Outra Loja Ltda', status: 'entregue' },
  ]);
  assert.equal((await enviar('PATCH', '/api/gestao/cargas/pcs-77050-r0-tst/entregas/1', { nome: ' ' })).status, 400);
  assert.equal((await enviar('PATCH', '/api/gestao/cargas/pcs-77050-r0-tst/entregas/9', { nome: 'X' })).status, 404);
});

