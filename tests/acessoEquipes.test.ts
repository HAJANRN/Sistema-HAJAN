import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-equipes-'));
const salt = randomBytes(16);
const arquivo = path.join(dir, 'senha-admin.txt');
fs.writeFileSync(arquivo, `scrypt$${salt.toString('hex')}$${scryptSync('senha-mestre', salt, 64).toString('hex')}\n`);
process.env.FRIBOI_TUNEL_TAILSCALE = 'off';
process.env.FRIBOI_SENHA_ARQUIVO = arquivo;
process.env.FRIBOI_TOKEN_VISITA = 'chave-de-teste-para-assinar-cookies-equipes';
delete process.env.FRIBOI_AUTH;

const acesso = await import('../server/usuarios/acesso.js' as string);
const equipes = await import('../server/usuarios/equipes.js' as string);

const { criarArmazemDeSessoes } = await import('../server/usuarios/sessoes.js' as string);
const armazem = criarArmazemDeSessoes(new DatabaseSync(':memory:'));
acesso.definirArmazemDeSessoes(() => armazem);
const entrar = (usuarioId: number | null) =>
  acesso.headerCookieSessaoLocal(armazem.criar({ usuarioId, trocarSenha: false }));

const req = (cookie?: string) => ({
  headers: cookie ? { cookie } : {},
  socket: { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1' },
});
const contas = new Map<number, { id: number; papel: string }>();
acesso.definirResolvedorUsuario((id: number) => contas.get(id) ?? null);

test('login mestre continua entrando como administração', () => {
  const cookie = entrar(null).split(';')[0];
  assert.equal(acesso.decidir(req(cookie)), 'administracao');
  assert.equal(acesso.usuarioDaSessao(req(cookie)), null);
});

test('conta da equipe entra com a equipe que está no banco agora', () => {
  contas.set(7, { id: 7, papel: 'vendas' });
  const cookie = entrar(7).split(';')[0];
  assert.equal(acesso.decidir(req(cookie)), 'vendas');
  assert.equal(acesso.usuarioDaSessao(req(cookie)), 7);
  contas.set(7, { id: 7, papel: 'logistica' });
  assert.equal(acesso.decidir(req(cookie)), 'logistica');
});

test('conta desativada perde a sessão na hora', () => {
  contas.set(8, { id: 8, papel: 'ti' });
  const cookie = entrar(8).split(';')[0];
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
  const cookie = entrar(9).split(';')[0];
  const adulterado = cookie.replace(/.$/, (c: string) => (c === 'A' ? 'B' : 'A'));
  assert.notEqual(adulterado, cookie);
  assert.equal(acesso.decidir(req(adulterado)), 'operacao');
});

test('sessão revogada (senha trocada ou saída) não vale', () => {
  contas.set(10, { id: 10, papel: 'vendas' });
  const cookie = entrar(10).split(';')[0];
  assert.equal(acesso.decidir(req(cookie)), 'vendas');
  armazem.revogarDaConta(10);
  assert.equal(acesso.decidir(req(cookie)), 'operacao');
});
