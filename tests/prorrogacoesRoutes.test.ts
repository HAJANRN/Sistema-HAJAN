import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { after, test } from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-prorrogacoes-'));
process.env.FRIBOI_DATA_DIR = dir;
process.env.FRIBOI_DB = path.join(dir, 'prorrogacoes.db');

const banco = await import('../server/emissor/emissorBanco.js' as string);
const rotas = await import('../server/faturamento/prorrogacoesRoutes.js' as string);

const app = express();
app.use(express.json({ limit: '64kb' }));
app.use('/api/prorrogacoes', rotas.router);
const servidor = app.listen(0, '127.0.0.1');
await new Promise<void>((resolver) => servidor.once('listening', resolver));
const url = `http://127.0.0.1:${(servidor.address() as { port: number }).port}/api/prorrogacoes`;

const corpo = { tipo: 'CHQ', numero: '7001', rota: 'ROTA TESTE', cliente: 'Cliente Teste', etapa: 'pedido', notas: ['2001'], assunto: 'Teste' };
const enviar = (rota: string, dados?: unknown) =>
  fetch(`${url}${rota}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados ?? {}) });

after(async () => {
  servidor.closeAllConnections();
  await new Promise<void>((resolver, rejeitar) => {
    servidor.close((erro: Error | undefined) => (erro ? rejeitar(erro) : resolver()));
  });
  banco.fechar();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('POST cria e GET lista pelo pedido', async () => {
  const criada = await enviar('', corpo);
  assert.equal(criada.status, 201);
  const registro = await criada.json();
  assert.equal(registro.situacao, 'aguardando');
  const lista = await fetch(`${url}?tipo=CHQ&numero=7001&rota=${encodeURIComponent('ROTA TESTE')}`);
  assert.equal(lista.status, 200);
  const { itens } = await lista.json();
  assert.deepEqual(itens.map((item: { id: number }) => item.id), [registro.id]);
});

test('POST /:id/respondida e /:id/cancelar', async () => {
  const a = await (await enviar('', corpo)).json();
  const b = await (await enviar('', { ...corpo, notas: ['2002'] })).json();
  const respondida = await (await enviar(`/${a.id}/respondida`)).json();
  assert.equal(respondida.situacao, 'respondida');
  assert.equal(respondida.origemResposta, 'manual');
  const cancelada = await (await enviar(`/${b.id}/cancelar`)).json();
  assert.equal(cancelada.situacao, 'cancelada');
  assert.equal((await enviar('/9999/respondida')).status, 404);
});

test('id não numérico dá 400', async () => {
  assert.equal((await enviar('/abc/respondida')).status, 400);
  assert.equal((await enviar('/0/cancelar')).status, 400);
  assert.equal((await enviar('/-3/cancelar')).status, 400);
});

test('corpo inválido dá 400', async () => {
  assert.equal((await enviar('', { ...corpo, tipo: 'PCS' })).status, 400);
  assert.equal((await enviar('', { ...corpo, notas: [] })).status, 400);
  assert.equal((await enviar('', {})).status, 400);
});

test('POST repetido do mesmo pedido aguardando devolve o mesmo registro', async () => {
  const novo = { ...corpo, numero: '7002' };
  const a = await (await enviar('', novo)).json();
  const b = await (await enviar('', novo)).json();
  assert.equal(b.id, a.id);
});
