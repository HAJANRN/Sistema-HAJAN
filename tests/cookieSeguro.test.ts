import assert from 'node:assert/strict';
import { test } from 'node:test';

// O ambiente precisa estar pronto antes de importar o módulo (config lê as variáveis na carga).
process.env.FRIBOI_PROXY_CONFIAVEL = '1';
process.env.FRIBOI_TOKEN_VISITA = 'chave-de-teste-para-assinar-cookies-cookieSeguro';
delete process.env.FRIBOI_AUTH;

const acesso = await import('../server/acesso.js' as string);

const cookies = () => [
  acesso.headerCookieAdmin(),
  acesso.headerCookieUsuario(1, 1),
  acesso.headerCookieSessao('vendas'),
  acesso.headerCookieSair(),
];

test('com proxy confiável, todo cookie sai com Secure e HttpOnly', () => {
  for (const c of cookies()) {
    assert.match(c, /HttpOnly/);
    assert.match(c, /; Secure/);
  }
});
