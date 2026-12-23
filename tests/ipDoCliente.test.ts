import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.FRIBOI_TOKEN_VISITA = 'chave-de-teste-para-assinar-cookies-ipDoCliente';
const { ipDoCliente } = await import('../server/usuarios/acesso.js' as string);

test('usa req.ip (o IP real quando o proxy é confiável)', () => {
  assert.equal(ipDoCliente({ ip: '203.0.113.9', socket: { remoteAddress: '100.64.0.7' } }), '203.0.113.9');
});

test('sem req.ip, cai no endereço do socket', () => {
  assert.equal(ipDoCliente({ socket: { remoteAddress: '100.64.0.7' } }), '100.64.0.7');
});

test('sem nada, devolve desconhecido', () => {
  assert.equal(ipDoCliente({}), 'desconhecido');
  assert.equal(ipDoCliente({ socket: {} }), 'desconhecido');
});
