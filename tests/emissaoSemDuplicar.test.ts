import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { montarApi } from './helpers.ts';

const api = await montarApi();
after(() => api.fechar());

// Cartões de teste (número >= 9000) e os da MRB (unidade dos testes antigos) vindos da cópia do banco real não
// podem virar "cartão parecido" de um teste que não é do aviso: o resultado dependeria do backup usado.
beforeEach(() => {
  const banco = new DatabaseSync(api.db);
  banco.exec("DELETE FROM deliveries WHERE order_id IN (SELECT id FROM orders WHERE number >= 9000 OR UPPER(route) = 'MRB'); DELETE FROM orders WHERE number >= 9000 OR UPPER(route) = 'MRB'");
  banco.close();
});

const hoje = new Date().toLocaleDateString('sv-SE');
const produto = (codigo: string, extra: Record<string, unknown> = {}) => ({
  codigo, descricao: `TESTE ${codigo}`, qtd: 10, unidade: 'kg', peso: 1, preco: 5, prazo: '7', categoria: 'CXS', ...extra,
});
const corpo = (numero: string, over: Record<string, unknown> = {}, jbs = { pedido_jbs: '81230001', inst_filial: '587001' }) => ({
  numero, atencao: 'x', local: 'Natal', unidade: 'MRB - MARABÁ', dataEmissao: hoje, dataEmbarque: hoje, dataEntrega: hoje,
  entregas: [{ cliente: 'LOJA UM (123)', operacao: 9, destino: '', jbs, produtos: [produto('T-1')] }],
  ...over,
});

test('pedido de caixaria com produto sem categoria volta 400 citando o código', async () => {
  const entregas = [{
    cliente: 'LOJA UM (123)', operacao: 9, destino: '', jbs: { pedido_jbs: '81230010', inst_filial: '587010' },
    produtos: [produto('T-1'), produto('T-2', { categoria: undefined })],
  }];
  const resposta = await api.post('/api/emissor/pedidos', corpo('9300', { entregas }));
  assert.equal(resposta.status, 400);
  assert.match((await resposta.json()).error, /fora de caixaria: T-2 – /);
});

test('pedido de caixaria sem esse produto emite', async () => {
  const entregas = [{
    cliente: 'LOJA UM (123)', operacao: 9, destino: '', jbs: { pedido_jbs: '81230011', inst_filial: '587011' },
    produtos: [produto('T-1')],
  }];
  assert.equal((await api.post('/api/emissor/pedidos', corpo('9301', { entregas }))).status, 200);
});

const mesma = { pedido_jbs: '81239999', inst_filial: '587999' };
const outra = { pedido_jbs: '81238888', inst_filial: '587888' };
const post = (numero: string, over: Record<string, unknown> = {}, jbs = mesma) => api.post('/api/emissor/pedidos', corpo(numero, over, jbs));

test('a segunda emissão da mesma instrução volta 409 duplicado com os números', async () => {
  assert.equal((await post('9400')).status, 200);
  const segunda = await post('9401');
  assert.equal(segunda.status, 409);
  const dados = await segunda.json();
  assert.equal(dados.duplicado, true);
  assert.deepEqual(dados.numeros, ['9400']);
  assert.match(dados.error, /já tem o pedido nº 9400/);
});

test('com emitirMesmoAssim o segundo sai', async () => {
  assert.equal((await post('9401', { emitirMesmoAssim: true })).status, 200);
});

test('corrigir o pedido não é duplicado, mesmo com a instrução em dois pedidos', async () => {
  assert.equal((await post('9400', { substituir: true })).status, 200);
});

test('mesmo número sem substituir continua dando "já existe o pedido"', async () => {
  const unica = { pedido_jbs: '81237777', inst_filial: '587777' };
  assert.equal((await post('9430', {}, unica)).status, 200);
  const resposta = await post('9430', {}, unica);
  assert.equal(resposta.status, 409);
  const dados = await resposta.json();
  assert.equal(dados.existe, true);
  assert.equal(dados.duplicado, undefined);
});

test('o lote ignora emitirMesmoAssim', async () => {
  const resposta = await post('9420', { semDuplicar: true, emitirMesmoAssim: true });
  assert.equal(resposta.status, 409);
  assert.equal((await resposta.json()).duplicado, true);
});

test('o lote não repete número já ligado à instrução em outra categoria', async () => {
  const instrucao = { pedido_jbs: '81236666', inst_filial: '587666' };
  const pcs = { entregas: [{ cliente: 'LOJA UM (123)', operacao: 9, destino: '', jbs: instrucao, produtos: [produto('T-1', { categoria: 'PÇS' })] }] };
  assert.equal((await post('9440', pcs, instrucao)).status, 200);
  const resposta = await post('9440', { semDuplicar: true }, instrucao);
  assert.equal(resposta.status, 409);
  assert.equal((await resposta.json()).duplicado, true);
});

const aft = (numero: string, jbs: Record<string, string>, over: Record<string, unknown> = {}) =>
  api.post('/api/emissor/pedidos', corpo(numero, { unidade: 'AFT - ALTA FLORESTA', dataEmbarque: '2031-03-02', ...over }, jbs));

function cartaoSemInstrucao() {
  const banco = new DatabaseSync(api.db);
  banco.prepare("INSERT OR REPLACE INTO orders (id, type, number, revision, route, ship_date, branch_instruction, updated_at) VALUES ('cxs-9500-r0-aft', 'CXS', 9500, 'R0', 'AFT', '2031-03-01', NULL, '2031-03-01')").run();
  banco.close();
}

test('cartão da mesma unidade sem instrução ligada: 409 parecidos, que se confirma', async () => {
  cartaoSemInstrucao();
  const resposta = await aft('9501', { pedido_jbs: '81235001', inst_filial: '587501' });
  assert.equal(resposta.status, 409);
  const dados = await resposta.json();
  assert.equal(dados.parecidos, true);
  assert.match(dados.error, /^há pedido\(s\) da mesma unidade sem instrução ligada: 9500 \(AFT/);
  assert.equal(dados.cartoes[0].numero, '9500');
  assert.equal((await aft('9501', { pedido_jbs: '81235001', inst_filial: '587501' }, { emitirMesmoAssim: true })).status, 200);
});

test('substituir não passa pelo aviso de cartão parecido', async () => {
  cartaoSemInstrucao();
  assert.equal((await aft('9501', { pedido_jbs: '81235001', inst_filial: '587501' }, { substituir: true })).status, 200);
});

test('o lote também é parado pelo aviso de cartão parecido', async () => {
  cartaoSemInstrucao();
  const resposta = await aft('9502', { pedido_jbs: '81235002', inst_filial: '587502' }, { semDuplicar: true, emitirMesmoAssim: true });
  assert.equal(resposta.status, 409);
  assert.equal((await resposta.json()).parecidos, true);
});
