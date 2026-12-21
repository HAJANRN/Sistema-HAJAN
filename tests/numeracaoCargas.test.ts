import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { montarApi, tirarCartoesSemInstrucao } from './helpers.ts';
import { montarPdf, paginaPedido, pedidoNosso } from './jbsPdf.ts';

const api = await montarApi();
after(() => api.fechar());

test('o próximo número da instrução fechada não repete um que já está em Cargas', async () => {
  const hoje = new Date().toLocaleDateString('sv-SE');
  const db = new DatabaseSync(api.db);
  db.prepare(
    `INSERT INTO orders (id, type, number, revision, route, ship_date, delivery_date, source_file, updated_at)
     VALUES ('cxs-9001-r0-mrb', 'CXS', 9001, 'R0', 'MRB', ?, ?, 'planilha.xlsx', ?)`,
  ).run(hoje, hoje, new Date().toISOString());
  db.close();
  const resposta = await fetch(`${api.url}/api/emissor/jbs/instrucao`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf' },
    body: new Uint8Array(montarPdf([paginaPedido(pedidoNosso)])),
  });
  assert.equal(resposta.status, 200);
  const { montadas } = await resposta.json();
  assert.equal(montadas[0].numero, '9002');
});

test('o lote não gera o segundo pedido de uma instrução que já tem pedido', async () => {
  tirarCartoesSemInstrucao(api.db); // o cartão de planilha do teste anterior dispararia o aviso de cartão parecido
  const hoje = new Date().toLocaleDateString('sv-SE');
  const corpo = (numero: string, over: Record<string, unknown> = {}) => ({
    numero, atencao: 'x', local: 'Natal', unidade: 'MRB - MARABÁ', dataEmissao: hoje, dataEmbarque: hoje, dataEntrega: hoje,
    entregas: [{ cliente: 'LOJA UM (123)', operacao: 9, destino: '', jbs: { pedido_jbs: '81234567', inst_filial: '587654' },
      produtos: [{ codigo: 'T-1', descricao: 'TESTE', qtd: 10, unidade: 'kg', peso: 1, preco: 5, prazo: '7', categoria: 'CXS' }] }],
    ...over,
  });
  assert.equal((await api.post('/api/emissor/pedidos', corpo('9100', { semDuplicar: true }))).status, 200);
  const segundo = await api.post('/api/emissor/pedidos', corpo('9101', { semDuplicar: true }));
  assert.equal(segundo.status, 409);
  assert.match((await segundo.json()).error, /já tem o pedido nº 9100/);
  // pelo formulário agora também pede confirmação; confirmada ("Emitir mesmo assim"), sai
  const semConfirmar = await api.post('/api/emissor/pedidos', corpo('9101'));
  assert.equal(semConfirmar.status, 409);
  assert.equal((await semConfirmar.json()).duplicado, true);
  assert.equal((await api.post('/api/emissor/pedidos', corpo('9101', { emitirMesmoAssim: true }))).status, 200);
});
