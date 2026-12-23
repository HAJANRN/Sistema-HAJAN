import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import express from 'express';

const { criarRouterPedidosMtz, criarRouterPedidosScript } = await import('../server/montagem/pedidosMtzRoutes.js' as string);
const { prepararPedidosMtz } = await import('../server/montagem/pedidosMtzBanco.js' as string);
const { prepararEstoque, salvarEstoque } = await import('../server/vendas/estoqueBanco.js' as string);

const TOKEN = 'token-de-teste-do-estoque-com-32-caracteres-ou-mais';

const pedido = {
  numero: '1',
  cliente: 'CLIENTE TESTE',
  cidade: 'NATAL',
  embarque: '2026-12-10',
  entrega: '2026-12-14',
  filial: 'MTZ',
  situacao: 'mtz',
  conferir: null,
  itens: [{ codigo: '1', descricao: 'PRODUTO CONGELADO', kg: 2000 }],
  kg: 2000,
};

/** Leitor de mentira: o corpo é a própria data de impressão, ou "ruim". */
const ler = async (arquivo: Buffer) => {
  const texto = arquivo.toString();
  if (texto === 'ruim') throw Object.assign(new Error('o PDF não é o de pedidos HAJAN'), { status: 400 });
  return { impressoEm: texto, pedidos: [pedido] };
};

async function servir(token = TOKEN) {
  const db = prepararPedidosMtz(prepararEstoque(new DatabaseSync(':memory:')));
  const banco = () => db;
  const app = express();
  app.use('/api/pedidos-mtz/pdf', criarRouterPedidosScript({ token, banco, ler }));
  app.use('/api/pedidos-mtz', criarRouterPedidosMtz({ banco, ler }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/pedidos-mtz`;
  const enviar = (rota: string, corpo: string, cabecalhos: Record<string, string> = { 'x-token-estoque': TOKEN }) =>
    fetch(`${url}${rota}`, { method: 'POST', body: corpo, headers: cabecalhos });
  const sugestoes = async () => (await fetch(`${url}/sugestoes`)).json();
  return { db, enviar, sugestoes, fechar: () => server.close() };
}

test('sem variável de token a rota do script dá 404; token errado dá 401', async () => {
  const sem = await servir('');
  assert.equal((await sem.enviar('/pdf', '2026-12-09T08:00:00')).status, 404);
  sem.fechar();
  const s = await servir();
  assert.equal((await s.enviar('/pdf', '2026-12-09T08:00:00', { 'x-token-estoque': 'errado' })).status, 401);
  assert.equal((await s.sugestoes()).pedidos, null);
  s.fechar();
});

test('guarda o PDF mais novo e ignora o mais antigo', async () => {
  const s = await servir();
  const novo = await (await s.enviar('/pdf', '2026-12-09T08:00:00')).json();
  assert.deepEqual(novo, { ok: true, impressoEm: '2026-12-09T08:00:00', mtz: 1, salvo: true });
  const velho = await (await s.enviar('/pdf', '2026-12-08T08:00:00')).json();
  assert.equal(velho.salvo, false);
  assert.equal((await s.sugestoes()).pedidos.impressoEm, '2026-12-09T08:00:00');
  s.fechar();
});

test('PDF recusado mantém os pedidos atuais', async () => {
  const s = await servir();
  await s.enviar('/pdf', '2026-12-09T08:00:00');
  const r = await s.enviar('/manual', 'ruim', {});
  assert.equal(r.status, 400);
  assert.equal((await s.sugestoes()).pedidos.impressoEm, '2026-12-09T08:00:00');
  s.fechar();
});

test('sem estoque ou sem pedidos não sugere nada; com os dois, sugere', async () => {
  const s = await servir();
  await s.enviar('/manual', '2026-12-09T08:00:00', {});
  const antes = await s.sugestoes();
  assert.equal(antes.estoque, null);
  assert.deepEqual([antes.cargas, antes.faltas, antes.semFilial, antes.conferir], [[], [], [], []]);

  const linha = { data: '2026-12-10', unidade: 'DMT', temperatura: 'CONGELADO', codigo: '1', descricao: 'PRODUTO', disponibilidade: 5000, estoquePronto: 0, estoqueChao: 0 };
  salvarEstoque(s.db, { data: '2026-12-10', linhas: [linha] }, '2026-12-10T08:00:00.000Z');
  const depois = await s.sugestoes();
  assert.equal(depois.estoque.planilha, '2026-12-10');
  assert.equal(depois.cargas[0].unidade, 'DMT');
  assert.equal(depois.cargas[0].kg, 2000);
  s.fechar();
});
