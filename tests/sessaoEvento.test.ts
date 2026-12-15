import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { api } from '../src/api.ts';
import { caminhoDaResposta, deveAtualizarSessao, deveAvisarSessao, EVENTO_SESSAO } from '../src/sessaoEvento.ts';

test('401 e o código trocar-senha avisam; outros erros não', () => {
  assert.equal(deveAvisarSessao(401, undefined, '/api/orders'), true);
  assert.equal(deveAvisarSessao(403, 'trocar-senha', '/api/orders'), true);
  assert.equal(deveAvisarSessao(403, undefined, '/api/orders'), false);
  assert.equal(deveAvisarSessao(500, undefined, '/api/orders'), false);
});

test('login, saída, sessão e minha-senha nunca avisam', () => {
  for (const caminho of ['/api/entrada', '/api/entrada-firebase', '/api/saida', '/api/sessao', '/api/minha-senha']) {
    assert.equal(deveAvisarSessao(401, undefined, caminho), false, caminho);
    assert.equal(deveAvisarSessao(403, 'trocar-senha', caminho), false, caminho);
  }
});

test('caminhoDaResposta tira o domínio e a query; sem URL devolve vazio', () => {
  const resposta = { url: 'http://localhost:8787/api/orders?x=1' } as Response;
  assert.equal(caminhoDaResposta(resposta), '/api/orders');
  assert.equal(caminhoDaResposta({ url: '' } as Response), '');
});

const fetchOriginal = globalThis.fetch;
const windowOriginal = (globalThis as { window?: unknown }).window;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
  (globalThis as { window?: unknown }).window = windowOriginal;
});

test('uma resposta 401 da API dispara o evento hajan:sessao e ainda lança o erro normal', async () => {
  const eventos: string[] = [];
  (globalThis as { window?: unknown }).window = {
    dispatchEvent: (evento: Event) => {
      eventos.push(evento.type);
      return true;
    },
  };
  globalThis.fetch = (async () => {
    const resposta = new Response(JSON.stringify({ error: 'entre com usuário e senha para continuar' }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    });
    Object.defineProperty(resposta, 'url', { value: 'http://localhost/api/orders' });
    return resposta;
  }) as typeof fetch;

  await assert.rejects(api.session(), { message: 'entre com usuário e senha para continuar' });
  assert.deepEqual(eventos, [EVENTO_SESSAO]);
});

test('só uma sessão normal em uso refaz a verificação; login e troca obrigatória não', () => {
  assert.equal(deveAtualizarSessao(true, false), true);
  assert.equal(deveAtualizarSessao(false, false), false);
  assert.equal(deveAtualizarSessao(true, true), false);
  assert.equal(deveAtualizarSessao(false, true), false);
});
