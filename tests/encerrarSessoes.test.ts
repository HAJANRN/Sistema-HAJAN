import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { copiarBanco, RAIZ } from './helpers.ts';

/** Sobe o servidor de verdade numa cópia do banco; o login mestre começa com uma senha forte. */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-encerrar-'));
const SENHA_MESTRE = 'Mestre-Forte-123';
const SENHA = 'Senha-Forte-123';
const SENHA_REDEFINIDA = 'Redefinida-Forte-456';
const db = path.join(dir, 'hajan.db');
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

const entrar = async (usuario: string, senha: string, cookieEnviado = '') => {
  const resposta = await chamar('POST', '/api/entrada', { usuario, senha }, cookieEnviado);
  return { status: resposta.status, cookie: cookieDe(resposta) };
};

const status = async (cookie: string) => (await chamar('GET', '/api/orders', undefined, cookie)).status;

let mestre = '';
const criarConta = async (usuario: string, papel = 'vendas') => {
  const resposta = await chamar('POST', '/api/usuarios', { usuario, nome: usuario, papel, senha: SENHA }, mestre);
  assert.equal(resposta.status, 201);
  return ((await resposta.json()) as { id: number }).id;
};

/** Lê a linha da sessão direto do banco; o cookie é `s-<id>.<carimbo>.<assinatura>`. */
const linhaDaSessao = (cookie: string) => {
  const id = decodeURIComponent(cookie.split('=').slice(1).join('=')).replace(/^s-/, '').split('.')[0];
  const banco = new DatabaseSync(db);
  try {
    return banco.prepare('SELECT revogada FROM sessoes WHERE id = ?').get(id) as { revogada: number } | undefined;
  } finally {
    banco.close();
  }
};

const idDoCookie = (cookie: string) =>
  decodeURIComponent(cookie.split('=').slice(1).join('=')).replace(/^s-/, '').split('.')[0];

/** Simula uma conta antiga com senha fraca: marca a sessão para só poder trocar a senha. */
const marcarParaTrocar = (cookie: string) => {
  const banco = new DatabaseSync(db);
  try {
    banco.prepare('UPDATE sessoes SET trocar_senha = 1 WHERE id = ?').run(idDoCookie(cookie));
  } finally {
    banco.close();
  }
};

const totalDeSessoes = () => {
  const banco = new DatabaseSync(db);
  try {
    return (banco.prepare('SELECT COUNT(*) AS n FROM sessoes').get() as { n: number }).n;
  } finally {
    banco.close();
  }
};

before(async () => {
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
      FRIBOI_SENHA: SENHA_MESTRE,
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
  mestre = (await entrar('admin', SENHA_MESTRE)).cookie;
});

after(async () => {
  if (servidor && servidor.exitCode === null) {
    const saiu = new Promise((resolve) => servidor.once('exit', resolve));
    servidor.kill();
    await saiu;
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('encerrar-outras revoga as outras sessões da conta, mantém a atual e conta as encerradas', async () => {
  await criarConta('ana.outras');
  await criarConta('bia.outras');
  const primeira = await entrar('ana.outras', SENHA);
  const segunda = await entrar('ana.outras', SENHA);
  const deOutra = await entrar('bia.outras', SENHA);

  const resposta = await chamar('POST', '/api/sessoes/encerrar-outras', undefined, primeira.cookie);

  assert.equal(resposta.status, 200);
  assert.deepEqual(await resposta.json(), { encerradas: 1 });
  assert.equal(await status(segunda.cookie), 401);
  assert.equal(await status(primeira.cookie), 200);
  assert.equal(await status(deOutra.cookie), 200);
});

test('encerrar-outras do login mestre revoga só as outras sessões mestres', async () => {
  await criarConta('caio.mestre');
  const equipe = await entrar('caio.mestre', SENHA);
  const outraMestre = await entrar('admin', SENHA_MESTRE);

  const resposta = await chamar('POST', '/api/sessoes/encerrar-outras', undefined, mestre);

  assert.equal(resposta.status, 200);
  assert.ok(((await resposta.json()) as { encerradas: number }).encerradas >= 1);
  assert.equal(await status(outraMestre.cookie), 401);
  assert.equal(await status(mestre), 200);
  assert.equal(await status(equipe.cookie), 200);
});

test('administração encerra todas as sessões de uma conta e o dono perde o acesso', async () => {
  const id = await criarConta('duda.encerrada');
  const a = await entrar('duda.encerrada', SENHA);
  const b = await entrar('duda.encerrada', SENHA);

  const resposta = await chamar('POST', `/api/usuarios/${id}/encerrar-sessoes`, undefined, mestre);

  assert.equal(resposta.status, 200);
  assert.deepEqual(await resposta.json(), { encerradas: 2 });
  assert.equal(await status(a.cookie), 401);
  assert.equal(await status(b.cookie), 401);
  assert.equal((await entrar('duda.encerrada', SENHA)).status, 200);
});

test('desativar a conta pelo PATCH derruba a sessão na hora e deixa a linha revogada', async () => {
  const id = await criarConta('edu.desativado');
  const sessao = await entrar('edu.desativado', SENHA);
  assert.equal(await status(sessao.cookie), 200);

  const resposta = await chamar('PATCH', `/api/usuarios/${id}`, { ativo: false }, mestre);

  assert.equal(resposta.status, 200);
  assert.equal(await status(sessao.cookie), 401);
  assert.equal(linhaDaSessao(sessao.cookie)?.revogada, 1);
});

test('redefinir a senha pela administração derruba as sessões da conta e revoga as linhas', async () => {
  const id = await criarConta('fabi.redefinida');
  const a = await entrar('fabi.redefinida', SENHA);
  const b = await entrar('fabi.redefinida', SENHA);
  const deOutra = await entrar('ana.outras', SENHA);

  const resposta = await chamar('PATCH', `/api/usuarios/${id}`, { senha: SENHA_REDEFINIDA }, mestre);

  assert.equal(resposta.status, 200);
  assert.equal(await status(a.cookie), 401);
  assert.equal(await status(b.cookie), 401);
  assert.equal(linhaDaSessao(a.cookie)?.revogada, 1);
  assert.equal(linhaDaSessao(b.cookie)?.revogada, 1);
  assert.equal(await status(deOutra.cookie), 200);
  assert.equal((await entrar('fabi.redefinida', SENHA_REDEFINIDA)).status, 200);
});

test('editar só o nome não encerra as sessões da conta', async () => {
  const id = await criarConta('gui.renomeado');
  const sessao = await entrar('gui.renomeado', SENHA);

  const resposta = await chamar('PATCH', `/api/usuarios/${id}`, { nome: 'Gui Novo' }, mestre);

  assert.equal(resposta.status, 200);
  assert.equal(await status(sessao.cookie), 200);
});

test('equipe sem permissão não encerra sessões de uma conta', async () => {
  const id = await criarConta('hugo.vendas');
  const vendas = await entrar('hugo.vendas', SENHA);

  const resposta = await chamar('POST', `/api/usuarios/${id}/encerrar-sessoes`, undefined, vendas.cookie);

  assert.equal(resposta.status, 403);
  assert.equal(await status(vendas.cookie), 200);
});

test('id desconhecido dá 404 e id que não é número positivo dá 400', async () => {
  const desconhecido = await chamar('POST', '/api/usuarios/999999/encerrar-sessoes', undefined, mestre);
  assert.equal(desconhecido.status, 404);

  for (const ruim of ['abc', '0', '-3', '1.5']) {
    const resposta = await chamar('POST', `/api/usuarios/${ruim}/encerrar-sessoes`, undefined, mestre);
    assert.equal(resposta.status, 400, ruim);
  }
});

test('sem sessão, encerrar-outras responde 401', async () => {
  assert.equal((await chamar('POST', '/api/sessoes/encerrar-outras')).status, 401);
});

test('entrar de novo com o cookie da sessão anterior revoga a anterior', async () => {
  await criarConta('iris.relogin');
  const primeira = await entrar('iris.relogin', SENHA);
  const segunda = await entrar('iris.relogin', SENHA, primeira.cookie);

  assert.equal(segunda.status, 200);
  assert.equal(await status(primeira.cookie), 401);
  assert.equal(await status(segunda.cookie), 200);
  assert.equal(linhaDaSessao(primeira.cookie)?.revogada, 1);
});

test('login que falha não cria sessão nenhuma', async () => {
  await criarConta('jonas.falha');
  const antes = totalDeSessoes();
  const resposta = await chamar('POST', '/api/entrada', { usuario: 'jonas.falha', senha: 'errada-errada' });

  assert.equal(resposta.status, 403);
  assert.equal(resposta.headers.get('set-cookie'), null);
  assert.equal(totalDeSessoes(), antes);
});

test('senha nova fraca em minha-senha dá 400 e a sessão continua marcada e pode tentar de novo', async () => {
  await criarConta('kaue.fraca');
  const { cookie } = await entrar('kaue.fraca', SENHA);
  marcarParaTrocar(cookie);

  const fraca = await chamar('POST', '/api/minha-senha', { atual: SENHA, nova: 'abc' }, cookie);

  assert.equal(fraca.status, 400);
  assert.equal(await status(cookie), 403);
  const forte = await chamar('POST', '/api/minha-senha', { atual: SENHA, nova: SENHA_REDEFINIDA }, cookie);
  assert.equal(forte.status, 200);
});

test('sessão marcada para trocar a senha leva 403 em encerrar-outras', async () => {
  await criarConta('lara.marcada');
  const { cookie } = await entrar('lara.marcada', SENHA);
  marcarParaTrocar(cookie);

  const resposta = await chamar('POST', '/api/sessoes/encerrar-outras', undefined, cookie);

  assert.equal(resposta.status, 403);
});

test('ids 1abc, 1e3 e um número fora do alcance seguro dão 400 em encerrar-sessoes', async () => {
  for (const ruim of ['1abc', '1e3', '99999999999999999999']) {
    const resposta = await chamar('POST', `/api/usuarios/${ruim}/encerrar-sessoes`, undefined, mestre);
    assert.equal(resposta.status, 400, ruim);
  }
});

test('ativo falso (0) pelo PATCH também derruba as sessões, e ativo true não', async () => {
  const idZero = await criarConta('mara.zero');
  const idLigado = await criarConta('nico.ligado');
  const deZero = await entrar('mara.zero', SENHA);
  const deLigado = await entrar('nico.ligado', SENHA);

  assert.equal((await chamar('PATCH', `/api/usuarios/${idLigado}`, { ativo: true }, mestre)).status, 200);
  assert.equal(await status(deLigado.cookie), 200);

  assert.equal((await chamar('PATCH', `/api/usuarios/${idZero}`, { ativo: 0 }, mestre)).status, 200);
  assert.equal(await status(deZero.cookie), 401);
});
