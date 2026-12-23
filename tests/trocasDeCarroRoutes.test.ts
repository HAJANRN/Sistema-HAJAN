import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import express from 'express';

const { criarRouterTrocas } = await import('../server/cargas/trocasDeCarroRoutes.js' as string);
const { prepararTrocas } = await import('../server/cargas/trocasDeCarro.js' as string);

const subir = async (conferir: () => Promise<unknown[]>) => {
  const db = new DatabaseSync(':memory:');
  prepararTrocas(db);
  db.prepare("INSERT INTO trocas_de_carro (quando, pedido_jbs, cliente, inst_filial, fonte, situacao, de_numero, para_numero) VALUES ('2026-12-17T10:00:00Z','1','CLIENTE A','737477','carteira','movida','3877','3881')").run();
  const app = express();
  app.use('/api/emissor', criarRouterTrocas({ banco: () => db, conferir }));
  const servidor = app.listen(0);
  const { port } = servidor.address() as AddressInfo;
  return { base: `http://127.0.0.1:${port}/api/emissor`, fechar: () => servidor.close() };
};

test('GET /trocas lista o registro e POST /trocas/conferir confere e devolve a lista', async () => {
  let chamadas = 0;
  const { base, fechar } = await subir(async () => { chamadas += 1; return [{}, {}]; });
  try {
    const lista = await (await fetch(`${base}/trocas`)).json();
    assert.equal(lista.trocas[0].cliente, 'CLIENTE A');
    assert.equal(lista.trocas[0].de, '3877');
    const conferida = await (await fetch(`${base}/trocas/conferir`, { method: 'POST' })).json();
    assert.equal(chamadas, 1);
    assert.equal(conferida.conferidas, 2);
    assert.equal(conferida.trocas.length, 1);
  } finally {
    fechar();
  }
});

test('POST /trocas/conferir devolve 500 com mensagem quando a conferência falha', async () => {
  const { base, fechar } = await subir(async () => { throw new Error('quebrou'); });
  try {
    const r = await fetch(`${base}/trocas/conferir`, { method: 'POST' });
    assert.equal(r.status, 500);
    assert.match((await r.json()).error, /não consegui conferir/);
  } finally {
    fechar();
  }
});
