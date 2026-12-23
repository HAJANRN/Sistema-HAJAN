import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';

const { criarRouterPiCarteira } = await import('../server/vendas/piCarteiraRoutes.js' as string);

const pedido = (numero: string, rua: string) => ({
  numero,
  operacao: 'Venda-C/Mov',
  mae: false,
  codigo: '900001',
  cliente: 'MERCADO EXEMPLO LTDA',
  cnpj: '11.222.333/0001-44',
  endereco: rua,
  lancamento: '04/12/2026',
  embarque: '07/12/2026',
  entrega: '11/12/2026',
  itens: [{ codigo: '100001', produto: 'COSTELA DE TESTE', quantidade: 10, unidade: 'KG', preco: 20.5, total: 205 }],
  totalValor: 205,
  totalKg: 10,
  prazo: '',
  avisos: [],
});

/** Leitor de mentira: recusa o corpo "ruim". */
const ler = async (arquivo: Buffer) => {
  if (arquivo.toString() === 'ruim') throw Object.assign(new Error('o PDF não é o de pedidos HAJAN'), { status: 400 });
  return [pedido('1', 'RUA A'), pedido('2', 'RUA B')];
};

async function servir() {
  const app = express();
  const memoria = new DatabaseSync(':memory:');
  let relogio = 0;
  app.use(
    '/api/pi-carteira',
    criarRouterPiCarteira({ ler, prazos: () => new Map(), banco: () => memoria, agora: () => new Date(Date.UTC(2026, 11, 17, 12, 0, relogio++)).toISOString() }),
  );
  const server = app.listen(0, '127.0.0.1');
  server.unref(); // um teste que falha não pode deixar o processo preso
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/pi-carteira`;
  const enviar = (rota: string, corpo = 'pdf', nome = 'PEDIDOS HAJAN 17-12.pdf') =>
    fetch(`${url}${rota}`, { method: 'POST', body: corpo, headers: { 'x-nome-arquivo': encodeURIComponent(nome) } });
  const buscar = (rota: string) => fetch(`${url}${rota}`);
  return { enviar, buscar, fechar: () => server.close(), memoria };
}

test('lista os pedidos sem devolver CNPJ e gera o PDF', async () => {
  const s = await servir();
  const resumo = await s.enviar('');
  assert.equal(resumo.status, 200);
  assert.equal(resumo.headers.get('cache-control'), 'no-store');
  const corpo = await resumo.text();
  assert.equal(JSON.parse(corpo).pis, 2);
  assert.deepEqual(JSON.parse(corpo).pedidos[0].produtos, ['100001 COSTELA DE TESTE']);
  assert.ok(!corpo.includes('11.222.333'));

  const pdf = await s.enviar('/pdf?pedido=2');
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.match(pdf.headers.get('content-disposition') ?? '', /PI 2\.pdf/);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  s.fechar();
});

test('arquivo recusado volta com a explicação', async () => {
  const s = await servir();
  const res = await s.enviar('', 'ruim');
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /não é o de pedidos/);
  s.fechar();
});

test('o PDF enviado fica guardado e as PIs saem dele sem mandar o arquivo de novo', async () => {
  const s = await servir();
  const enviado = await (await s.enviar('', 'pdf-1', 'PEDIDOS HAJAN 17-12.pdf')).json();
  assert.equal(enviado.arquivo.nome, 'PEDIDOS HAJAN 17-12.pdf');
  assert.equal(enviado.arquivo.pis, 2);

  const lista = await (await s.buscar('/arquivos')).json();
  assert.equal(lista.length, 1);
  assert.equal(lista[0].id, enviado.arquivo.id);

  const resumo = await (await s.buscar(`/arquivos/${enviado.arquivo.id}`)).json();
  assert.equal(resumo.pis, 2);
  assert.equal(JSON.stringify(resumo).includes('11.222.333'), false);

  const pdf = await s.buscar(`/arquivos/${enviado.arquivo.id}/pdf?pedido=1`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.match(pdf.headers.get('content-disposition') ?? '', /PI 1\.pdf/);
  assert.equal((await s.buscar('/arquivos/999')).status, 404);
  assert.equal((await s.buscar('/arquivos/abc/pdf')).status, 404);
  s.fechar();
});

test('o mesmo PDF não duplica, PDF ruim não é guardado e só ficam os 10 mais novos', async () => {
  const s = await servir();
  await s.enviar('', 'igual');
  await s.enviar('', 'igual', 'outro nome.pdf');
  assert.equal((await s.enviar('', 'ruim')).status, 400);
  let lista = await (await s.buscar('/arquivos')).json();
  assert.equal(lista.length, 1);
  assert.equal(lista[0].nome, 'outro nome.pdf');
  for (let i = 0; i < 25; i += 1) await s.enviar('', `versao-${i}`);
  lista = await (await s.buscar('/arquivos')).json();
  assert.equal(lista.length, 10);
  assert.equal(lista[0].nome, 'PEDIDOS HAJAN 17-12.pdf');
  s.fechar();
});
