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
