import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import express from 'express';

const { criarRouterPiCarteira } = await import('../server/piCarteiraRoutes.js' as string);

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
  app.use('/api/pi-carteira', criarRouterPiCarteira({ ler, prazos: () => new Map() }));
  const server = app.listen(0, '127.0.0.1');
  server.unref(); // um teste que falha não pode deixar o processo preso
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/pi-carteira`;
  const enviar = (rota: string, corpo = 'pdf') => fetch(`${url}${rota}`, { method: 'POST', body: corpo });
  return { enviar, fechar: () => server.close() };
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
