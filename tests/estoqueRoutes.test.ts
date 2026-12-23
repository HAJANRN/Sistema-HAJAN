import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import express from 'express';
import * as XLSX from 'xlsx';

const { criarRouterEstoque, criarRouterEstoqueScript, criarRouterPrecosScript } = await import('../server/vendas/estoqueRoutes.js' as string);
const { prepararEstoque } = await import('../server/vendas/estoqueBanco.js' as string);

const TOKEN = 'token-de-teste-do-estoque-com-32-caracteres-ou-mais';

function xlsb(data: string, produtos: unknown[][]): Buffer {
  const wb = XLSX.utils.book_new();
  const linhas = [
    ['Data da Disponibilidade', data],
    ['Empresa', 'AFT'],
    ['Produto Código', 'Descrição Produto', 'Disponibilidade', 'Estoque Pronto', 'Carteira Alocada'],
    ...produtos,
    ['Total Geral', 1],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linhas), 'DISPONIBILIDADE GERAL');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsb' }) as Buffer;
}

async function servir(token = TOKEN) {
  const db = prepararEstoque(new DatabaseSync(':memory:'));
  const banco = () => db;
  const app = express();
  app.use('/api/estoque/planilha', criarRouterEstoqueScript({ token, banco }));
  app.use('/api/estoque/precos', criarRouterPrecosScript({ token, banco }));
  app.use('/api/estoque', criarRouterEstoque({ banco }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/estoque`;
  const enviar = (rota: string, corpo: Buffer | string, cabecalhos: Record<string, string> = {}) =>
    fetch(`${url}${rota}`, { method: 'POST', body: corpo as BodyInit, headers: cabecalhos });
  return { url, enviar, fechar: () => server.close() };
}

test('sem variável de token a rota do script dá 404', async () => {
  const s = await servir('');
  const r = await s.enviar('/planilha', xlsb('10/12/2026', []), { 'x-token-estoque': TOKEN });
  assert.equal(r.status, 404);
  s.fechar();
});

test('token errado dá 401 e não grava', async () => {
  const s = await servir();
  const r = await s.enviar('/planilha', xlsb('10/12/2026', [[1, 'A', 5, 5, 0]]), { 'x-token-estoque': 'errado' });
  assert.equal(r.status, 401);
  assert.deepEqual(await (await fetch(s.url)).json(), { vazio: true });
  s.fechar();
});

test('token certo grava e GET devolve a data e os itens; reenvio não duplica', async () => {
  const s = await servir();
  const arquivo = xlsb('10/12/2026', [[121, 'RABO', 16712.1, 17712.1, 1000]]);
  for (let i = 0; i < 2; i += 1) {
    const r = await s.enviar('/planilha', arquivo, { 'x-token-estoque': TOKEN });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: true, data: '2026-12-10', itens: 1, origem: 'aba', salvo: true });
  }
  const atual = await (await fetch(s.url)).json();
  assert.equal(atual.planilha, '2026-12-10');
  assert.equal(atual.itens.length, 1);
  assert.deepEqual(atual.unidades, ['AFT']);
  assert.equal(atual.itens[0].codigo, '121');
  s.fechar();
});

test('POST /manual grava', async () => {
  const s = await servir();
  const r = await s.enviar('/manual', xlsb('09/12/2026', [[1, 'A', 5, 5, 0]]));
  assert.equal(r.status, 200);
  assert.equal((await (await fetch(s.url)).json()).planilha, '2026-12-09');
  s.fechar();
});

test('planilha inválida dá 400 e mantém a anterior', async () => {
  const s = await servir();
  await s.enviar('/manual', xlsb('10/12/2026', [[1, 'A', 5, 5, 0]]));
  const r = await s.enviar('/planilha', 'isto não é planilha', { 'x-token-estoque': TOKEN });
  assert.equal(r.status, 400);
  assert.equal((await (await fetch(s.url)).json()).planilha, '2026-12-10');
  s.fechar();
});

test('planilha mais antiga responde salvo false', async () => {
  const s = await servir();
  await s.enviar('/manual', xlsb('10/12/2026', [[1, 'A', 5, 5, 0]]));
  const r = await s.enviar('/manual', xlsb('09/12/2026', [[2, 'B', 5, 5, 0]]));
  assert.equal((await r.json()).salvo, false);
  s.fechar();
});

test('GET aceita filtros e ignora valores inválidos', async () => {
  const s = await servir();
  await s.enviar('/manual', xlsb('10/12/2026', [[1, 'A', 5, 5, 0]]));
  const ok = await (await fetch(`${s.url}?unidade=AFT&temperatura=CONGELADO&data=2026-12-10`)).json();
  assert.equal(ok.itens.length, 1);
  const invalido = await (await fetch(`${s.url}?unidade=XXX&temperatura=%27%3B&data=ontem`)).json();
  assert.deepEqual(invalido.selecionado, { data: '2026-12-10', unidade: 'AFT', temperatura: 'CONGELADO' });
  s.fechar();
});

function tabelaPrecos(linhas: unknown[][] = [[121, 'RABO', 'FRIBOI', 31, 30, 0]]): Buffer {
  const wb = XLSX.utils.book_new();
  const dados = [['TABELA'], ['Vigencia: 03 a 07/11'], ['PRODUTO CÓDIGO', 'PRODUTO', 'LINHA', 'PREÇO COMERCIAL', 'PREÇO RÉGUA', 'VAR SEM ANT'], ...linhas];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(dados), 'NE');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

test('tabela de preços: sem variável 404, token errado 401', async () => {
  const sem = await servir('');
  assert.equal((await sem.enviar('/precos', tabelaPrecos(), { 'x-token-estoque': TOKEN })).status, 404);
  sem.fechar();
  const s = await servir();
  assert.equal((await s.enviar('/precos', tabelaPrecos(), { 'x-token-estoque': 'errado' })).status, 401);
  s.fechar();
});

test('tabela de preços: token certo grava e GET /disponivel devolve o preço pelo código', async () => {
  const s = await servir();
  await s.enviar('/manual', xlsb('10/12/2026', [[121, 'RABO', 5, 5, 0]]));
  const r = await s.enviar('/precos', tabelaPrecos(), { 'x-token-estoque': TOKEN });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, itens: 1, vigencia: 'Vigencia: 03 a 07/11' });
  const d = await (await fetch(`${s.url}/disponivel`)).json();
  assert.equal(d.vigencia, 'Vigencia: 03 a 07/11');
  assert.deepEqual(d.produtos[0], { codigo: '121', descricao: 'RABO', unidades: ['AFT'], quantidades: { AFT: 5 }, preco: 31, regua: 30 });
  s.fechar();
});

test('tabela de preços inválida dá 400 e mantém a anterior; manual com login grava', async () => {
  const s = await servir();
  await s.enviar('/manual', xlsb('10/12/2026', [[121, 'RABO', 5, 5, 0]]));
  await s.enviar('/manual-precos', tabelaPrecos());
  const ruim = await s.enviar('/precos', 'lixo', { 'x-token-estoque': TOKEN });
  assert.equal(ruim.status, 400);
  const d = await (await fetch(`${s.url}/disponivel`)).json();
  assert.equal(d.produtos[0].preco, 31);
  s.fechar();
});

test('GET /disponivel: sem planilha devolve vazio e produto fora da tabela fica sem preço', async () => {
  const s = await servir();
  assert.deepEqual(await (await fetch(`${s.url}/disponivel`)).json(), { vazio: true });
  await s.enviar('/manual', xlsb('10/12/2026', [[777, 'OUTRO', 5, 5, 0]]));
  await s.enviar('/manual-precos', tabelaPrecos());
  const d = await (await fetch(`${s.url}/disponivel`)).json();
  assert.deepEqual(d.produtos[0], { codigo: '777', descricao: 'OUTRO', unidades: ['AFT'], quantidades: { AFT: 5 }, preco: null, regua: null });
  s.fechar();
});
