import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { SEM_SERVIDOR, api } from '../src/api.ts';

const fetchOriginal = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
});

/** Troca o fetch por uma resposta fixa, como o navegador receberia. */
function responder(corpo: string, status: number, tipo: string) {
  globalThis.fetch = (async () =>
    new Response(corpo, { status, headers: { 'content-type': tipo } })) as typeof fetch;
}

test('página HTML no lugar da API vira aviso claro (site publicado sem servidor)', async () => {
  responder('<!doctype html><html><body>app</body></html>', 200, 'text/html; charset=utf-8');
  await assert.rejects(api.session(), { message: SEM_SERVIDOR });
});

test('erro HTML (ex.: proxy sem servidor) também vira o aviso claro', async () => {
  responder('<html>Bad Gateway</html>', 502, 'text/html');
  await assert.rejects(api.session(), { message: SEM_SERVIDOR });
});

test('erro em JSON da API continua mostrando a mensagem do servidor', async () => {
  responder(JSON.stringify({ error: 'pedido não encontrado' }), 404, 'application/json; charset=utf-8');
  await assert.rejects(api.order('X'), { message: 'pedido não encontrado' });
});

test('resposta JSON normal passa sem mudança', async () => {
  responder(
    JSON.stringify({ role: 'operacao', senhaDefinida: true, revision: 1 }),
    200,
    'application/json; charset=utf-8',
  );
  assert.deepEqual(await api.session(), { role: 'operacao', senhaDefinida: true, revision: 1 });
});
