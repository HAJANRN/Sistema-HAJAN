import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { copiarBanco, RAIZ } from './helpers.ts';

/** Sobe o servidor de verdade (login e rotas de index.js) numa cópia do banco, só em 127.0.0.1. */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-servidor-'));
let servidor: ChildProcess;
let base = '';
let admin = '';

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

const entrar = async (usuario: string, senha: string) => {
  const resposta = await chamar('POST', '/api/entrada', { usuario, senha });
  return {
    status: resposta.status,
    cookie: String(resposta.headers.get('set-cookie') ?? '').split(';')[0],
  };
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
  // ambiente mínimo: nada de S:, Drive ou chaves da máquina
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
      FRIBOI_SENHA: 'senha-mestre-teste',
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
  admin = (await entrar('admin', 'senha-mestre-teste')).cookie;
  for (const usuario of ['vera.vendas', 'lucas.log']) {
    const criada = await chamar(
      'POST',
      '/api/usuarios',
      { usuario, nome: usuario, papel: usuario === 'lucas.log' ? 'logistica' : 'vendas', senha: 'Senha-Forte-123' },
      admin,
    );
    assert.equal(criada.status, 201);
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

const umPedido = async () => {
  const corpo = await (await chamar('GET', '/api/orders', undefined, admin)).json();
  if (process.env.DEPURAR) console.log(JSON.stringify(corpo).slice(0, 600));
  const { orders } = corpo as {
    orders: { id: string; deliveries: { seq: number }[] }[];
  };
  assert.ok(orders?.length, 'o banco de teste precisa ter pedidos');
  return orders[0];
};

test('o histórico do pedido registra quem alterou, não o login mestre', async () => {
  const { cookie } = await entrar('vera.vendas', 'Senha-Forte-123');
  const pedido = await umPedido();

  const resposta = await chamar('PATCH', `/api/orders/${pedido.id}`, { plates: 'ABC1D23' }, cookie);
  const { history } = (await resposta.json()) as { history: string };

  assert.match(history.split('\n').at(-1) ?? '', /· vera\.vendas · Placas/);
});

test('data-base pode ser alterada, filtrada e restaurada; rejeita datas impossíveis', async () => {
  const pedido = await umPedido();
  const { cookie } = await entrar('vera.vendas', 'Senha-Forte-123');
  const data = '2099-12-31';
  const original = (await (
    await chamar('GET', `/api/orders/${pedido.id}`, undefined, cookie)
  ).json()) as { deliveryDate: string | null };

  try {
    const atualizada = await chamar(
      'PATCH',
      `/api/orders/${pedido.id}`,
      { deliveryDate: data },
      cookie,
    );
    assert.equal(atualizada.status, 200);
    assert.equal((await atualizada.json()).deliveryDate, data);

    const listagem = (await (
      await chamar('GET', `/api/orders?from=${data}&to=${data}`, undefined, cookie)
    ).json()) as { orders: { id: string }[] };
    assert.ok(listagem.orders.some((order) => order.id === pedido.id));

    const invalida = await chamar(
      'PATCH',
      `/api/orders/${pedido.id}`,
      { deliveryDate: '2026-02-31' },
      cookie,
    );
    assert.equal(invalida.status, 400);
    assert.equal(
      (
        (await (
          await chamar('GET', `/api/orders/${pedido.id}`, undefined, cookie)
        ).json()) as { deliveryDate: string }
      ).deliveryDate,
      data,
    );
    const { history } = (await chamar('GET', `/api/orders/${pedido.id}`, undefined, cookie).then(
      (response) => response.json(),
    )) as { history: string };
    assert.match(history.split('\n').at(-1) ?? '', /· vera\.vendas · Data-base da entrega/);
  } finally {
    const restaurada = await chamar(
      'PATCH',
      `/api/orders/${pedido.id}`,
      { deliveryDate: null },
      cookie,
    );
    assert.equal(restaurada.status, 200);
    assert.equal((await restaurada.json()).deliveryDate, original.deliveryDate);
  }
});

test('senha errada de uma pessoa não bloqueia o login das outras', async () => {
  for (let i = 0; i < 5; i += 1) assert.equal((await entrar('lucas.log', 'errada')).status, 403);

  assert.equal((await entrar('lucas.log', 'Senha-Forte-123')).status, 429);
  assert.equal((await entrar('vera.vendas', 'Senha-Forte-123')).status, 200);
});

test('anexo que não dá para ler responde erro sem derrubar o servidor', async () => {
  const pedido = await umPedido();
  const envio = await fetch(
    `${base}/api/orders/${pedido.id}/deliveries/${pedido.deliveries[0].seq}/attachments?name=foto.txt`,
    { method: 'POST', headers: { 'content-type': 'text/plain', cookie: admin }, body: 'conteudo' },
  );
  const { attachment } = (await envio.json()) as { attachment: { id: string; name: string } };
  const achar = (pasta: string): string | undefined => {
    for (const item of fs.readdirSync(pasta, { withFileTypes: true })) {
      const caminho = path.join(pasta, item.name);
      if (item.isDirectory()) {
        const dentro = achar(caminho);
        if (dentro) return dentro;
      } else if (item.name.includes('foto')) return caminho;
    }
    return undefined;
  };
  const arquivo = achar(dir);
  assert.ok(arquivo, 'o anexo deveria estar em disco');
  // uma pasta no lugar do arquivo: existe, mas a leitura falha (como o S: caindo no meio)
  fs.rmSync(arquivo);
  fs.mkdirSync(arquivo);

  await chamar('GET', `/api/attachments/${attachment.id}/raw`, undefined, admin).then(
    (r) => r.arrayBuffer(),
    () => null,
  );
  await new Promise((resolve) => setTimeout(resolve, 200));

  assert.equal((await chamar('GET', '/api/health')).status, 200);
});
