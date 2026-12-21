import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { montarApi } from './helpers.ts';

const api = await montarApi();
after(() => api.fechar());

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
