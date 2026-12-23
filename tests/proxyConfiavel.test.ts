import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, test } from 'node:test';
import express from 'express';

process.env.FRIBOI_TOKEN_VISITA = 'chave-de-teste-para-assinar-cookies';

const { configurarProxy, ipDoCliente } = await import('../server/usuarios/acesso.js' as string);

const servidores: Server[] = [];

/** Sobe um Express mínimo numa porta efêmera cuja rota devolve o IP que o sistema enxerga. */
async function subirApp(confiavel: boolean): Promise<string> {
  const app = express();
  configurarProxy(app, confiavel);
  app.get('/ip', (req, res) => res.send(ipDoCliente(req)));
  const servidor = await new Promise<Server>((resolver) => {
    const s = app.listen(0, '127.0.0.1', () => resolver(s));
  });
  servidores.push(servidor);
  const { port } = servidor.address() as { port: number };
  return `http://127.0.0.1:${port}/ip`;
}

async function ipVisto(url: string, encaminhado: string): Promise<string> {
  const resposta = await fetch(url, { headers: { 'X-Forwarded-For': encaminhado } });
  return resposta.text();
}

const ehIpDoSocket = (ip: string) => ip === '127.0.0.1' || ip === '::ffff:127.0.0.1';

after(async () => {
  await Promise.all(servidores.map((s) => new Promise((resolver) => { s.close(resolver); s.closeAllConnections(); })));
});

test('sem a variável, o cabeçalho X-Forwarded-For forjado é ignorado', async () => {
  const url = await subirApp(false);
  assert.ok(ehIpDoSocket(await ipVisto(url, '203.0.113.9')));
});

test('com a variável, o IP vem do cabeçalho do proxy', async () => {
  const url = await subirApp(true);
  assert.equal(await ipVisto(url, '203.0.113.9'), '203.0.113.9');
});

test('com a variável, vale a entrada do proxy mais próximo e a forjada à esquerda é ignorada', async () => {
  const url = await subirApp(true);
  assert.equal(await ipVisto(url, '203.0.113.9, 198.51.100.7'), '198.51.100.7');
});
