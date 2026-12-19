import assert from 'node:assert/strict';
import { test } from 'node:test';
import { iniciarDemo } from '../demo.mjs';

test('demonstração sobe isolada e cada equipe entra', async () => {
  process.env.FRIBOI_GMAIL_USUARIO = 'nao@deve.passar';
  const demo = await iniciarDemo();
  try {
    for (const equipe of ['administracao', 'logistica', 'vendas']) {
      const cookie = await demo.entrar(equipe);
      assert.equal((await fetch(demo.url + '/api/orders', { headers: { cookie } })).status, 200, equipe);
    }
    const caminhos = Object.entries(demo.ambiente).filter(([k]) => /(_DIRS?|_ROOT|_DB|_JSON)$/.test(k));
    assert.ok(caminhos.length >= 10);
    assert.ok(demo.ambiente.FRIBOI_CREDITO_JSON, 'sem isto o servidor lê o crédito real do projeto');
    assert.deepEqual(caminhos.filter(([, v]) => !v.startsWith(demo.dir)), []);
    assert.equal(demo.ambiente.FRIBOI_GMAIL_USUARIO, undefined);
  } finally {
    await demo.parar();
  }
});
