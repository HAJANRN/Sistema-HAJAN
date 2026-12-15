import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-equipes-'));
const salt = randomBytes(16);
const arquivo = path.join(dir, 'senha-admin.txt');
fs.writeFileSync(arquivo, `scrypt$${salt.toString('hex')}$${scryptSync('senha-mestre', salt, 64).toString('hex')}\n`);
process.env.FRIBOI_TUNEL_TAILSCALE = 'off';
process.env.FRIBOI_SENHA_ARQUIVO = arquivo;
process.env.FRIBOI_TOKEN_VISITA = 'chave-de-teste-para-assinar-cookies-equipes';
delete process.env.FRIBOI_AUTH;

const acesso = await import('../server/acesso.js' as string);
const equipes = await import('../server/equipes.js' as string);

const req = (cookie?: string) => ({
  headers: cookie ? { cookie } : {},
  socket: { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1' },
});
const contas = new Map<number, { id: number; papel: string }>();
acesso.definirResolvedorUsuario((id: number, sessao: number) => (sessao === 1 ? contas.get(id) ?? null : null));

test('login mestre continua entrando como administração', () => {
  const cookie = acesso.headerCookieAdmin().split(';')[0];
  assert.equal(acesso.decidir(req(cookie)), 'administracao');
  assert.equal(acesso.usuarioDaSessao(req(cookie)), null);
});

test('conta da equipe entra com a equipe que está no banco agora', () => {
  contas.set(7, { id: 7, papel: 'vendas' });
  const cookie = acesso.headerCookieUsuario(7).split(';')[0];
  assert.equal(acesso.decidir(req(cookie)), 'vendas');
  assert.equal(acesso.usuarioDaSessao(req(cookie)), 7);
  contas.set(7, { id: 7, papel: 'logistica' });
  assert.equal(acesso.decidir(req(cookie)), 'logistica');
});

test('conta desativada perde a sessão na hora', () => {
  contas.set(8, { id: 8, papel: 'ti' });
  const cookie = acesso.headerCookieUsuario(8).split(';')[0];
  assert.equal(acesso.decidir(req(cookie)), 'ti');
  contas.delete(8);
  assert.equal(acesso.decidir(req(cookie)), 'operacao');
});

test('chat é liberado para as equipes operacionais', () => {
  for (const papel of ['logistica', 'vendas']) {
    assert.equal(equipes.podeAcessarApi(papel, 'GET', '/chat/conversas'), true);
    assert.equal(equipes.podeAcessarApi(papel, 'POST', '/chat/conversas'), true);
  }
});

test('cookie adulterado não vale', () => {
  contas.set(9, { id: 9, papel: 'vendas' });
  const cookie = acesso.headerCookieUsuario(9).split(';')[0].replace('u-9-1', 'u-1-1');
  assert.equal(acesso.decidir(req(cookie)), 'operacao');
});

test('sessão de senha antiga (versão diferente) não vale', () => {
  contas.set(10, { id: 10, papel: 'vendas' });
  const cookie = acesso.headerCookieUsuario(10, 2).split(';')[0];
  assert.equal(acesso.decidir(req(cookie)), 'operacao');
});
