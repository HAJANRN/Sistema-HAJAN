import assert from 'node:assert/strict';
import { createHmac, randomBytes, scryptSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-sessao-acesso-'));
const salt = randomBytes(16);
const arquivo = path.join(dir, 'senha-admin.txt');
fs.writeFileSync(arquivo, `scrypt$${salt.toString('hex')}$${scryptSync('senha-mestre', salt, 64).toString('hex')}\n`);
const SEGREDO = 'chave-de-teste-para-assinar-cookies-sessao-no-acesso';
process.env.FRIBOI_TUNEL_TAILSCALE = 'off';
process.env.FRIBOI_SENHA_ARQUIVO = arquivo;
process.env.FRIBOI_TOKEN_VISITA = SEGREDO;
delete process.env.FRIBOI_AUTH;

const acesso = await import('../server/usuarios/acesso.js' as string);
const { criarArmazemDeSessoes } = await import('../server/usuarios/sessoes.js' as string);

const armazem = criarArmazemDeSessoes(new DatabaseSync(':memory:'));
let obter: () => unknown = () => armazem;
acesso.definirArmazemDeSessoes(() => obter());

const contas = new Map<number, { id: number; papel: string }>();
acesso.definirResolvedorUsuario((id: number) => contas.get(id) ?? null);

const req = (cookie?: string) => ({
  headers: cookie ? { cookie } : {},
  socket: { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1' },
});
const cookieDe = (header: string) => header.split(';')[0];
const entrar = (usuarioId: number | null) =>
  cookieDe(acesso.headerCookieSessaoLocal(armazem.criar({ usuarioId, trocarSenha: false })));

/** Cookie no formato da fase 1: conteúdo assinado com o mesmo segredo. */
const cookieAntigo = (prefixo: string) => {
  const conteudo = `${prefixo}.${Date.now() + 3_600_000}`;
  const assinatura = createHmac('sha256', SEGREDO).update(conteudo).digest('base64url');
  return `expedicao_admin=${conteudo}.${assinatura}`;
};

test('cookie de sessão do mestre entra como administração, sem conta', () => {
  const cookie = entrar(null);
  assert.match(cookie, /^expedicao_admin=s-[A-Za-z0-9_-]{43}\.\d+\.[A-Za-z0-9_-]+$/);
  assert.equal(acesso.decidir(req(cookie)), 'administracao');
  assert.equal(acesso.usuarioDaSessao(req(cookie)), null);
});

test('sessão de conta da equipe vale com a equipe que está no banco agora', () => {
  contas.set(7, { id: 7, papel: 'vendas' });
  const cookie = entrar(7);
  assert.equal(acesso.decidir(req(cookie)), 'vendas');
  assert.equal(acesso.usuarioDaSessao(req(cookie)), 7);
  contas.set(7, { id: 7, papel: 'logistica' });
  assert.equal(acesso.decidir(req(cookie)), 'logistica');
});

test('sessão revogada vira operação', () => {
  const cookie = entrar(null);
  assert.equal(acesso.decidir(req(cookie)), 'administracao');
  armazem.revogar(acesso.sessaoDaRequisicao(req(cookie)).id);
  assert.equal(acesso.decidir(req(cookie)), 'operacao');
  assert.equal(acesso.sessaoDaRequisicao(req(cookie)), null);
});

test('conta desativada (resolvedor devolve null) perde a sessão na hora', () => {
  contas.set(8, { id: 8, papel: 'ti' });
  const cookie = entrar(8);
  assert.equal(acesso.decidir(req(cookie)), 'ti');
  contas.delete(8);
  assert.equal(acesso.decidir(req(cookie)), 'operacao');
});

test('cookies no formato antigo (admin e u-N-M) não valem e não lançam', () => {
  contas.set(7, { id: 7, papel: 'vendas' });
  assert.equal(acesso.decidir(req(cookieAntigo('admin'))), 'operacao');
  assert.equal(acesso.decidir(req(cookieAntigo('u-7-1'))), 'operacao');
  assert.equal(acesso.usuarioDaSessao(req(cookieAntigo('u-7-1'))), null);
});

test('cookie adulterado ou fora do formato não vale', () => {
  const cookie = entrar(null);
  const trocado = cookie.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
  assert.notEqual(trocado, cookie);
  assert.equal(acesso.decidir(req(trocado)), 'operacao');
  assert.equal(acesso.decidir(req(cookieAntigo('s-curto'))), 'operacao');
  assert.equal(acesso.decidir(req(cookieAntigo(`s-${'a'.repeat(44)}`))), 'operacao');
});

test('armazém que lança exceção, getter nulo e sem armazém dão operação sem lançar', () => {
  const cookie = entrar(null);
  const antes = obter;
  try {
    obter = () => ({ ler: () => { throw new Error('banco fora do ar'); } });
    assert.equal(acesso.decidir(req(cookie)), 'operacao');
    obter = () => null;
    assert.equal(acesso.decidir(req(cookie)), 'operacao');
    obter = () => { throw new Error('sem armazém'); };
    assert.equal(acesso.decidir(req(cookie)), 'operacao');
  } finally {
    obter = antes;
  }
  assert.equal(acesso.decidir(req(cookie)), 'administracao');
});

test('o armazém só recebe texto no formato do id', () => {
  const recebidos: unknown[] = [];
  const antes = obter;
  obter = () => ({ ler: (id: unknown) => { recebidos.push(id); return null; } });
  try {
    acesso.decidir(req(cookieAntigo('admin')));
    acesso.decidir(req(cookieAntigo(`s-${'a'.repeat(43)}`)));
    acesso.decidir(req(cookieAntigo(`s-${'a'.repeat(44)}`)));
  } finally {
    obter = antes;
  }
  assert.deepEqual(recebidos, ['a'.repeat(43)]);
});

test('sessão marcada para trocar a senha só alcança sessão, minha-senha, saída e health', () => {
  assert.deepEqual([...acesso.ROTAS_COM_TROCA_PENDENTE].sort(), ['/health', '/minha-senha', '/saida', '/sessao']);
});
