import assert from 'node:assert/strict';
import { test } from 'node:test';

const { cabecalhosDeSeguranca, CSP_RELATORIO } = await import('../server/base/cabecalhos.js' as string);

function executar(nuvem: boolean) {
  const cabecalhos: Record<string, string> = {};
  let chamadasNext = 0;
  const res = { setHeader: (nome: string, valor: string) => { cabecalhos[nome] = valor; } };
  cabecalhosDeSeguranca({ nuvem })({}, res, () => { chamadasNext += 1; });
  return { cabecalhos, chamadasNext };
}

test('na rede local define os cabecalhos basicos e nao envia HSTS', () => {
  const { cabecalhos, chamadasNext } = executar(false);
  assert.equal(cabecalhos['X-Content-Type-Options'], 'nosniff');
  assert.equal(cabecalhos['X-Frame-Options'], 'DENY');
  assert.equal(cabecalhos['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.equal(cabecalhos['Permissions-Policy'], 'camera=(), microphone=(), geolocation=(), payment=()');
  assert.equal(cabecalhos['Content-Security-Policy-Report-Only'], CSP_RELATORIO);
  assert.equal('Strict-Transport-Security' in cabecalhos, false);
  assert.equal(chamadasNext, 1);
});

test('na nuvem envia tambem o HSTS', () => {
  const { cabecalhos, chamadasNext } = executar(true);
  assert.equal(cabecalhos['Strict-Transport-Security'], 'max-age=15552000; includeSubDomains');
  assert.equal(chamadasNext, 1);
});

test('a CSP e so de relatorio e bloqueia embutir em frame', () => {
  const { cabecalhos } = executar(true);
  assert.equal('Content-Security-Policy' in cabecalhos, false);
  assert.match(CSP_RELATORIO, /default-src 'self'/);
  assert.match(CSP_RELATORIO, /frame-ancestors 'none'/);
  assert.doesNotMatch(CSP_RELATORIO, /unsafe-eval/);
  const scriptSrc = CSP_RELATORIO.split(';').map((d: string) => d.trim()).find((d: string) => d.startsWith('script-src'));
  assert.equal(scriptSrc, "script-src 'self'");
});
