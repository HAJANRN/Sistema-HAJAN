import assert from 'node:assert/strict';
import { test } from 'node:test';

const { iniciarVarredura, estadoDaVarredura } = await import('../server/anomalias/varreduraDeCes.js' as string);
const esperar = () => new Promise((r) => setTimeout(r, 20));

test('roda uma vez por vez e guarda o resultado', async () => {
  let solta: (v: { lidas: number; avancadas: number }) => void = () => {};
  const lenta = () => new Promise<{ lidas: number; avancadas: number }>((r) => (solta = r));
  assert.equal(iniciarVarredura(lenta, 60), true);
  assert.equal(estadoDaVarredura().rodando, true);
  assert.equal(iniciarVarredura(lenta, 60), false);
  await esperar(); // a função só é chamada depois do primeiro ciclo
  solta({ lidas: 120, avancadas: 3 });
  await esperar();
  const e = estadoDaVarredura();
  assert.deepEqual([e.rodando, e.lidas, e.avancadas, e.erro], [false, 120, 3, null]);
});

test('falha vira erro curto no estado e libera a próxima', async () => {
  iniciarVarredura(async () => {
    throw new Error('Gmail recusou');
  }, 60);
  await esperar();
  assert.equal(estadoDaVarredura().erro, 'Gmail recusou');
  assert.equal(estadoDaVarredura().rodando, false);
});
