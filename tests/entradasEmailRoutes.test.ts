import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';

const { criarRouterEntradasEmail } = await import('../server/email/entradasEmailRoutes.js' as string);
const { prepararEntradas, registrarTentativa } = await import('../server/email/entradasEmail.js' as string);
const { podeAcessarApi } = await import('../server/usuarios/equipes.js' as string);

const db = prepararEntradas(new DatabaseSync(':memory:'));
let rodadas = 0;
const buscador = {
  rodarUmaVez: async () => { rodadas += 1; },
  estado: () => ({ ligado: true, ultimaVerificacao: '2026-12-21T15:00:00.000Z', ultimoErro: null }),
};
const app = express();
app.use('/entradas', criarRouterEntradasEmail({ banco: () => db, buscador }));
const servidor = app.listen(0, '127.0.0.1');
await new Promise<void>((resolver) => servidor.once('listening', resolver));
const base = `http://127.0.0.1:${(servidor.address() as { port: number }).port}`;
after(() => { servidor.closeAllConnections(); servidor.close(); });

test('GET devolve o estado do buscador e uma linha por tipo', async () => {
  registrarTentativa(db, { tipo: 'precos', chave: 'm1', dataEmail: new Date('2026-12-21T10:00:00Z'), resultado: 'ok', erro: null });
  const corpo = await (await fetch(`${base}/entradas`)).json();
  assert.equal(corpo.ligado, true);
  assert.equal(corpo.ultimaVerificacao, '2026-12-21T15:00:00.000Z');
  assert.deepEqual(corpo.tipos.map((t: { tipo: string }) => t.tipo), ['precos', 'ap', 'titulos', 'ra', 'faturamento']);
  assert.equal(corpo.tipos[0].resultado, 'ok');
  assert.equal(corpo.tipos[0].nome, 'Preços');
});

test('POST /verificar roda a busca uma vez e devolve o estado', async () => {
  const resposta = await fetch(`${base}/entradas/verificar`, { method: 'POST' });
  assert.equal(resposta.status, 200);
  assert.equal(rodadas, 1);
  assert.equal((await resposta.json()).ligado, true);
});

test('só Administração e TI chegam nessas rotas', () => {
  for (const papel of ['logistica', 'vendas']) {
    assert.equal(podeAcessarApi(papel, 'GET', '/gestao/entradas-email'), false);
    assert.equal(podeAcessarApi(papel, 'POST', '/gestao/entradas-email/verificar'), false);
  }
  for (const papel of ['administracao', 'ti']) assert.equal(podeAcessarApi(papel, 'GET', '/gestao/entradas-email'), true);
});
