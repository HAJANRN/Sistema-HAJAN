import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { after, test } from 'node:test';
import { planilhaAp, planilhaTitulos } from './fixturaAbatimento.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-abatimentos-'));
process.env.FRIBOI_DATA_DIR = dir;
process.env.FRIBOI_DB = path.join(dir, 'abatimentos.db');
process.env.FRIBOI_SENHA_ARQUIVO = path.join(dir, 'senha-admin.txt');
process.env.FRIBOI_SENHA = 'senha-de-teste';
process.env.FRIBOI_TOKEN_VISITA = 'chave-de-teste-para-assinar-sessoes-abatimentos';
process.env.FRIBOI_TUNEL_TAILSCALE = 'off';
delete process.env.FRIBOI_AUTH;

const { podeAcessarApi } = await import('../server/usuarios/equipes.js' as string);
const banco = await import('../server/emissor/emissorBanco.js' as string);
const rotas = await import('../server/abatimentos/abatimentosRoutes.js' as string);

const app = express();
app.use(express.json({ limit: '64kb' }));
app.use('/api/anomalias/abatimentos', rotas.router);
const servidor = app.listen(0, '127.0.0.1');
await new Promise<void>((resolver) => servidor.once('listening', resolver));
const url = `http://127.0.0.1:${(servidor.address() as { port: number }).port}/api/anomalias/abatimentos`;

after(async () => {
  servidor.closeAllConnections();
  await new Promise<void>((resolver) => servidor.close(() => resolver()));
  banco.fechar();
  fs.rmSync(dir, { recursive: true, force: true });
});

const enviar = (tipo: string, corpo: Buffer) =>
  fetch(`${url}/planilha/${tipo}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: new Uint8Array(corpo) });
const postar = (caminho: string, corpo: unknown = {}) =>
  fetch(`${url}${caminho}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
const selecao = { titulo: '0200000001-001', aps: ['0100000001-001'] };

test('envia as planilhas, registra um pedido e devolve o formulário', async () => {
  const ap = await enviar('ap', planilhaAp([{ saldo: 100.00 }]));
  assert.equal(ap.status, 200);
  assert.deepEqual(await ap.json(), { total: 1, descartadas: 0 });
  await enviar('titulos', planilhaTitulos([{ titulo: '0200000001-001', saldo: 5000, vencimento: '2099-01-10' }]));

  const semNada = await enviar('ap', planilhaAp([{ representante: 999 }]));
  assert.equal(semNada.status, 400);
  const painel = (await (await fetch(url)).json()) as { grupos: { disponivel: number }[] };
  assert.equal(painel.grupos[0].disponivel, 10000);

  const pedido = await postar('/pedidos', selecao);
  assert.equal(pedido.status, 201);
  const { id } = (await pedido.json()) as { id: number };
  assert.equal((await postar('/pedidos', selecao)).status, 409);

  const formulario = await postar('/formulario', { ...selecao, cnpj: '00000000000100', solicitante: 'Teste' });
  assert.equal(formulario.status, 200);
  assert.match(formulario.headers.get('content-type') ?? '', /spreadsheetml/);
  assert.match(formulario.headers.get('content-disposition') ?? '', /Formulario Abatimento NF JBS 123/);

  assert.equal((await postar(`/pedidos/${id}/entrou`)).status, 200);
  assert.equal((await postar(`/pedidos/${id}/cancelar`)).status, 200);
  assert.equal((await postar('/pedidos/999/cancelar')).status, 404);
  assert.equal((await postar('/pedidos/abc/cancelar')).status, 400);
});

test('tipo desconhecido é 404 e vendas pode enviar', async () => {
  assert.equal((await enviar('outra', planilhaAp([{}]))).status, 404);
  assert.equal(podeAcessarApi('vendas', 'PUT', '/anomalias/abatimentos/planilha/ap'), true);
});
