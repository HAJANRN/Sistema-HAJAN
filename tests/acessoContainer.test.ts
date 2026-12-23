import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

// Como no container: regra do túnel Tailscale desligada e senha vinda de um arquivo montado.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-container-'));
const salt = randomBytes(16);
const arquivo = path.join(dir, 'senha-admin.txt');
fs.writeFileSync(arquivo, `scrypt$${salt.toString('hex')}$${scryptSync('senha-de-teste', salt, 64).toString('hex')}\n`);
process.env.FRIBOI_TUNEL_TAILSCALE = 'off';
process.env.FRIBOI_SENHA_ARQUIVO = arquivo;
process.env.FRIBOI_TOKEN_VISITA = 'chave-de-teste-para-assinar-cookies-container';
delete process.env.FRIBOI_AUTH;

const acesso = await import('../server/usuarios/acesso.js' as string);

const { criarArmazemDeSessoes } = await import('../server/usuarios/sessoes.js' as string);
const armazem = criarArmazemDeSessoes(new DatabaseSync(':memory:'));
acesso.definirArmazemDeSessoes(() => armazem);
const entrar = (usuarioId: number | null) =>
  acesso.headerCookieSessaoLocal(armazem.criar({ usuarioId, trocarSenha: false }));

/** Requisição vinda da rede interna da plataforma (faixa 100.64/10, a mesma do Tailscale). */
const daPlataforma = (cookie?: string) => ({
  headers: cookie ? { cookie } : {},
  socket: { remoteAddress: '100.64.0.7', localAddress: '100.64.0.2' },
});

test('em container, acesso pela rede 100.64/10 não é tratado como túnel: pede login, não nega', () => {
  assert.equal(acesso.senhaDefinida(), true);
  assert.equal(acesso.decidir(daPlataforma()), 'operacao');
});

test('em container, a senha do arquivo montado entra e o cookie de administração vale', () => {
  assert.equal(acesso.conferirCredenciais('admin', 'senha-de-teste'), true);
  assert.equal(acesso.conferirCredenciais('admin', 'errada'), false);
  const cookie = entrar(null).split(';')[0];
  assert.equal(acesso.decidir(daPlataforma(cookie)), 'administracao');
});
