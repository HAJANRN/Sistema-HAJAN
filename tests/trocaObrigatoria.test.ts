import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { copiarBanco, RAIZ } from './helpers.ts';

/** Sobe o servidor de verdade numa cópia do banco; o login mestre começa com uma senha fraca. */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-troca-'));
const SENHA_FRACA = 'abc123';
const SENHA_FORTE = 'Senha-Forte-123';
const SENHA_NOVA = 'Outra-Senha-Forte-456';
let servidor: ChildProcess;
let base = '';

const portaLivre = () =>
  new Promise<number>((resolve) => {
    const sonda = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = sonda.address() as net.AddressInfo;
      sonda.close(() => resolve(port));
    });
  });

const chamar = (metodo: string, rota: string, corpo?: unknown, cookie = '') =>
  fetch(`${base}${rota}`, {
    method: metodo,
    headers: { 'content-type': 'application/json', cookie },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });

const cookieDe = (resposta: Response) => String(resposta.headers.get('set-cookie') ?? '').split(';')[0];

const entrar = async (usuario: string, senha: string) => {
  const resposta = await chamar('POST', '/api/entrada', { usuario, senha });
  const corpo = (await resposta.json()) as { role?: string; trocarSenha?: boolean };
  return { status: resposta.status, cookie: cookieDe(resposta), corpo };
};

const sessao = async (cookie: string) =>
  (await (await chamar('GET', '/api/sessao', undefined, cookie)).json()) as {
    role: string;
    trocarSenha: boolean;
  };

const trocar = (cookie: string, atual: string, nova: string) =>
  chamar('POST', '/api/minha-senha', { atual, nova }, cookie);

const hash = (senha: string) => {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${scryptSync(senha, salt, 64).toString('hex')}`;
};

/** Conta antiga: a senha fraca entra direto no banco, sem passar pela política das senhas novas. */
const inserirContaAntiga = (db: string, usuario: string, senha: string, senhaAlteradaEm: string | null = null) => {
  const banco = new DatabaseSync(db);
  banco.exec('PRAGMA busy_timeout = 5000');
  const agora = new Date().toISOString();
  banco
    .prepare(
      'INSERT INTO usuarios (usuario, nome, papel, senha_hash, ativo, criado_em, atualizado_em, senha_alterada_em) VALUES (?, ?, ?, ?, 1, ?, ?, ?)',
    )
    .run(usuario, usuario, 'vendas', hash(senha), agora, agora, senhaAlteradaEm);
  banco.close();
};

before(async () => {
  const db = path.join(dir, 'hajan.db');
  copiarBanco(path.join(RAIZ, 'data', 'hajan.db'), db);
  const porta = await portaLivre();
  base = `http://127.0.0.1:${porta}`;
  const vazia = (nome: string) => {
    const pasta = path.join(dir, nome);
    fs.mkdirSync(pasta, { recursive: true });
    return pasta;
  };
  servidor = spawn(process.execPath, [path.join(RAIZ, 'server', 'index.js')], {
    env: {
      SystemRoot: process.env.SystemRoot,
      PATH: process.env.PATH,
      TEMP: dir,
      TMP: dir,
      PORT: String(porta),
      FRIBOI_HOST: '127.0.0.1',
      FRIBOI_DB: db,
      FRIBOI_DATA_DIR: dir,
      FRIBOI_SENHA: SENHA_FRACA,
      FRIBOI_TUNEL_TAILSCALE: 'off',
      FRIBOI_NET_ROOT: vazia('rede'),
      FRIBOI_PEDIDOS_ROOT: vazia('pedidos'),
      FRIBOI_ANEXO_ROOT: vazia('relatorios'),
      FRIBOI_PDF_LOCAL_DIR: vazia('pdfs'),
      FRIBOI_PDF_DIRS: vazia('pdfs'),
      FRIBOI_CLONES_DIR: vazia('clones'),
      FRIBOI_CARTEIRA_DIR: vazia('carteira'),
      FRIBOI_XLSX_DIRS: vazia('planilhas'),
      FRIBOI_FATURAMENTO_DIRS: vazia('faturamento'),
    },
    stdio: process.env.DEPURAR ? 'inherit' : 'ignore',
  });
  for (let tentativa = 0; tentativa < 100; tentativa += 1) {
    if (await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await chamar('POST', '/api/entrada', { usuario: 'inicializacao', senha: 'senha-incorreta' });
  const contas: [string, string, string | null][] = [
    ['ana.fraca', SENHA_FRACA, null],
    ['bia.fraca', SENHA_FRACA, null],
    ['caio.fraca', SENHA_FRACA, null],
    ['duda.forte', SENHA_FORTE, new Date().toISOString()],
    ['erica.expirada', SENHA_FORTE, new Date(Date.now() - 91 * 24 * 60 * 60 * 1000).toISOString()],
    ['felipe.primeiro', SENHA_FORTE, null],
  ];
  for (const [usuario, senha, senhaAlteradaEm] of contas) {
    inserirContaAntiga(db, usuario, senha, senhaAlteradaEm);
  }
});

after(async () => {
  if (servidor && servidor.exitCode === null) {
    const saiu = new Promise((resolve) => servidor.once('exit', resolve));
    servidor.kill();
    await saiu;
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('senha fraca entra marcada para troca, na resposta do login e na sessão', async () => {
  const { status, cookie, corpo } = await entrar('ana.fraca', SENHA_FRACA);

  assert.equal(status, 200);
  assert.equal(corpo.role, 'vendas');
  assert.equal(corpo.trocarSenha, true);
  assert.equal((await sessao(cookie)).trocarSenha, true);
});

test('senha forte recente entra sem marca', async () => {
  const { corpo, cookie } = await entrar('duda.forte', SENHA_FORTE);

  assert.equal(corpo.trocarSenha, false);
  assert.equal((await sessao(cookie)).trocarSenha, false);
});

test('primeiro acesso e senha com mais de 90 dias exigem troca', async () => {
  const primeiroAcesso = await entrar('felipe.primeiro', SENHA_FORTE);
  assert.equal(primeiroAcesso.corpo.trocarSenha, true);

  const expirada = await entrar('erica.expirada', SENHA_FORTE);
  assert.equal(expirada.corpo.trocarSenha, true);
  assert.equal((await chamar('GET', '/api/orders', undefined, expirada.cookie)).status, 403);
  assert.equal((await trocar(expirada.cookie, SENHA_FORTE, SENHA_NOVA)).status, 200);
  assert.equal((await entrar('erica.expirada', SENHA_NOVA)).corpo.trocarSenha, false);
});

test('sessão marcada só alcança sessão, minha-senha, saída e health', async () => {
  const { cookie } = await entrar('bia.fraca', SENHA_FRACA);

  const bloqueada = await chamar('GET', '/api/orders', undefined, cookie);
  assert.equal(bloqueada.status, 403);
  assert.deepEqual(await bloqueada.json(), {
    error: 'troque a senha para continuar',
    codigo: 'trocar-senha',
  });
  assert.equal((await chamar('GET', '/api/sessao', undefined, cookie)).status, 200);
  assert.equal((await chamar('GET', '/api/health', undefined, cookie)).status, 200);
  assert.equal((await chamar('POST', '/api/saida', undefined, cookie)).status, 200);
});

test('sair revoga a sessão: o mesmo cookie depois vira 401', async () => {
  const { cookie } = await entrar('duda.forte', SENHA_FORTE);
  assert.equal((await chamar('GET', '/api/orders', undefined, cookie)).status, 200);

  await chamar('POST', '/api/saida', undefined, cookie);

  assert.equal((await chamar('GET', '/api/orders', undefined, cookie)).status, 401);
});

test('senha atual errada não troca, não libera e não revoga nada', async () => {
  const { cookie } = await entrar('ana.fraca', SENHA_FRACA);

  const resposta = await trocar(cookie, 'errada-errada', SENHA_NOVA);

  assert.equal(resposta.status, 400);
  assert.equal(resposta.headers.get('set-cookie'), null);
  assert.equal((await sessao(cookie)).trocarSenha, true);
  assert.equal((await chamar('GET', '/api/orders', undefined, cookie)).status, 403);
  assert.equal((await entrar('ana.fraca', SENHA_FRACA)).status, 200);
});

test('trocar a senha libera uma sessão nova e revoga a antiga e as outras da conta', async () => {
  const sessaoA = await entrar('caio.fraca', SENHA_FRACA);
  const sessaoB = await entrar('caio.fraca', SENHA_FRACA);

  const resposta = await trocar(sessaoA.cookie, SENHA_FRACA, SENHA_NOVA);

  assert.equal(resposta.status, 200);
  const novo = cookieDe(resposta);
  assert.notEqual(novo, sessaoA.cookie);
  assert.equal((await sessao(novo)).trocarSenha, false);
  assert.equal((await chamar('GET', '/api/orders', undefined, novo)).status, 200);
  assert.equal((await chamar('GET', '/api/orders', undefined, sessaoA.cookie)).status, 401);
  assert.equal((await chamar('GET', '/api/orders', undefined, sessaoB.cookie)).status, 401);
  assert.equal((await entrar('caio.fraca', SENHA_NOVA)).corpo.trocarSenha, false);
});

test('a troca de uma conta não derruba as sessões de outra conta', async () => {
  const outra = await entrar('duda.forte', SENHA_FORTE);
  const fraca = await entrar('ana.fraca', SENHA_FRACA);

  assert.equal((await trocar(fraca.cookie, SENHA_FRACA, SENHA_NOVA)).status, 200);

  assert.equal((await chamar('GET', '/api/orders', undefined, outra.cookie)).status, 200);
});

test('login mestre com senha fraca é marcado; a troca libera e revoga as outras sessões mestres', async () => {
  const mestreA = await entrar('admin', SENHA_FRACA);
  const mestreB = await entrar('admin', SENHA_FRACA);
  assert.equal(mestreA.corpo.role, 'administracao');
  assert.equal(mestreA.corpo.trocarSenha, true);
  assert.equal((await chamar('GET', '/api/orders', undefined, mestreA.cookie)).status, 403);
  const equipe = await entrar('duda.forte', SENHA_FORTE);

  const errada = await trocar(mestreA.cookie, 'errada-errada', SENHA_NOVA);
  assert.equal(errada.status, 400);
  assert.equal((await sessao(mestreA.cookie)).trocarSenha, true);

  const resposta = await trocar(mestreA.cookie, SENHA_FRACA, SENHA_NOVA);

  assert.equal(resposta.status, 200);
  const novo = cookieDe(resposta);
  assert.equal((await sessao(novo)).trocarSenha, false);
  assert.equal((await chamar('GET', '/api/orders', undefined, novo)).status, 200);
  assert.equal((await chamar('GET', '/api/orders', undefined, mestreA.cookie)).status, 401);
  assert.equal((await chamar('GET', '/api/orders', undefined, mestreB.cookie)).status, 401);
  assert.equal((await chamar('GET', '/api/orders', undefined, equipe.cookie)).status, 200);
  assert.equal((await entrar('admin', SENHA_NOVA)).corpo.trocarSenha, false);
});
