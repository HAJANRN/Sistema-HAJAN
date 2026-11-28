import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DOMINIO_USUARIOS, emailDoUsuario } from '../src/usuario.ts';

test('usuário vira e-mail interno no domínio do sistema', () => {
  assert.deepEqual(emailDoUsuario('joao'), { ok: true, email: `joao@${DOMINIO_USUARIOS}` });
  assert.deepEqual(emailDoUsuario('  Maria.Silva  '), { ok: true, email: 'maria.silva@hajan.local' });
  assert.deepEqual(emailDoUsuario('José'), { ok: true, email: 'jose@hajan.local' });
  assert.deepEqual(emailDoUsuario('ana_2'), { ok: true, email: 'ana_2@hajan.local' });
});

test('e-mail completo é usado como está', () => {
  assert.deepEqual(emailDoUsuario('Pessoa@Exemplo.com'), { ok: true, email: 'pessoa@exemplo.com' });
});

test('usuário vazio, com espaço ou caractere estranho é recusado com explicação', () => {
  for (const ruim of ['', '   ', 'joao silva', 'a', 'joao!', '.joao', 'x'.repeat(41)]) {
    const resultado = emailDoUsuario(ruim);
    assert.equal(resultado.ok, false, `deveria recusar "${ruim}"`);
    assert.ok(!resultado.ok && resultado.erro.length > 0);
  }
});
