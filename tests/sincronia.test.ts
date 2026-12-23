import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import express from 'express';

const { criarRouterSincronia, nomeSeguro } = await import('../server/base/sincronia.js' as string);
const agente = await import('../scripts/sincronia-railway.mjs' as string);

const TOKEN = 'token-de-teste-da-sincronia-com-32-caracteres-ou-mais';

/** Pastas e banco fictícios: nada aqui vem do banco do escritório. */
function ambiente() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-sincronia-'));
  const pasta = (nome: string) => {
    const p = path.join(dir, nome);
    fs.mkdirSync(p, { recursive: true });
    return p;
  };
  const banco = path.join(dir, 'hajan.db');
  const db = new DatabaseSync(banco);
  db.exec('PRAGMA journal_mode = WAL; CREATE TABLE orders (id TEXT PRIMARY KEY);');
  db.prepare('INSERT INTO orders (id) VALUES (?), (?)').run('PED-TESTE-1', 'PED-TESTE-2');
  db.close();
  const destinos = {
    pedidos: { pasta: pasta('nuvem/pedidos'), envio: true },
    'pedidos-pdf': { pasta: pasta('nuvem/pedidos-pdf'), envio: true, backup: true },
    faturamento: { pasta: pasta('nuvem/faturamento'), envio: true },
    carteira: { pasta: pasta('nuvem/carteira'), envio: true },
    credito: { pasta: pasta('nuvem/credito'), envio: true, nomes: ['decisao_credito.json'] },
    relatorios: { pasta: pasta('nuvem/relatorios'), backup: true },
    clones: { pasta: pasta('nuvem/clones'), backup: true },
    'anomalias-arquivos': { pasta: pasta('nuvem/anomalias-arquivos'), backup: true },
  };
  return { dir, pasta, banco, destinos };
}

async function servir(router: express.Router) {
  const app = express();
  app.use('/api/sincronia', router);
  app.use((erro: Error, req: express.Request, res: express.Response, next: express.NextFunction) => {
    void next;
    res.status(500).json({ error: erro.message });
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, fechar: () => new Promise((resolve) => server.close(resolve)) };
}

test('sem FRIBOI_TOKEN_SINCRONIA as rotas não existem; token errado é recusado', async () => {
  const amb = ambiente();
  const semToken = await servir(criarRouterSincronia({ token: '', destinos: amb.destinos, banco: amb.banco }));
  assert.equal((await fetch(`${semToken.url}/api/sincronia/status`)).status, 404);
  await semToken.fechar();

  const curto = await servir(criarRouterSincronia({ token: 'curto', destinos: amb.destinos, banco: amb.banco }));
  assert.equal((await fetch(`${curto.url}/api/sincronia/status`, { headers: { 'x-token-sincronia': 'curto' } })).status, 404);
  await curto.fechar();

  const s = await servir(criarRouterSincronia({ token: TOKEN, destinos: amb.destinos, banco: amb.banco }));
  assert.equal((await fetch(`${s.url}/api/sincronia/status`)).status, 401);
  assert.equal(
    (await fetch(`${s.url}/api/sincronia/banco`, { headers: { 'x-token-sincronia': `${TOKEN}x` } })).status,
    401,
  );
  assert.equal((await fetch(`${s.url}/api/sincronia/status`, { headers: { 'x-token-sincronia': TOKEN } })).status, 200);
  await s.fechar();
});

test('envio grava arquivo solto com a data original e recusa nome perigoso ou destino só de backup', async () => {
  const amb = ambiente();
  const s = await servir(criarRouterSincronia({ token: TOKEN, destinos: amb.destinos, banco: amb.banco }));
  const put = (consulta: Record<string, string>, corpo = 'conteudo') =>
    fetch(`${s.url}/api/sincronia/arquivo?${new URLSearchParams(consulta)}`, {
      method: 'PUT',
      body: corpo,
      headers: { 'x-token-sincronia': TOKEN, 'Content-Type': 'application/octet-stream' },
    });

  const mtime = Date.UTC(2026, 10, 20, 12, 0, 0);
  const ok = await put({ destino: 'faturamento', nome: 'FATURAMENTO TESTE.xlsx', mtime: String(mtime) });
  assert.equal(ok.status, 200);
  const gravado = path.join(amb.destinos.faturamento.pasta, 'FATURAMENTO TESTE.xlsx');
  assert.equal(fs.readFileSync(gravado, 'utf8'), 'conteudo');
  assert.equal(Math.floor(fs.statSync(gravado).mtimeMs), mtime);

  for (const nome of ['../fora.xlsx', '..\\fora.xlsx', 'sub/a.xlsx', '~$aberto.xlsx', '.oculto.xlsx', 'script.sh']) {
    assert.equal((await put({ destino: 'pedidos', nome })).status, 400, nome);
  }
  assert.equal((await put({ destino: 'relatorios', nome: 'a.pdf' })).status, 400);
  assert.equal((await put({ destino: 'credito', nome: 'outro.json' })).status, 400);
  assert.equal((await put({ destino: 'credito', nome: 'decisao_credito.json' }, '{}')).status, 200);
  assert.equal((await put({ destino: 'pedidos', nome: 'vazio.xlsx' }, '')).status, 400);
  assert.equal(fs.existsSync(path.join(amb.dir, 'nuvem', 'fora.xlsx')), false);
  assert.equal(fs.existsSync(path.join(amb.dir, 'fora.xlsx')), false);
  assert.equal(nomeSeguro('ok.xlsx'), 'ok.xlsx');
  await s.fechar();
});

test('backup: banco vem compactado e íntegro (inclusive o que está só no WAL); download não sai da pasta', async () => {
  const amb = ambiente();
  const aberto = new DatabaseSync(amb.banco);
  aberto.exec('PRAGMA wal_autocheckpoint = 0');
  aberto.prepare('INSERT INTO orders (id) VALUES (?)').run('PED-SO-NO-WAL');
  const s = await servir(criarRouterSincronia({ token: TOKEN, destinos: amb.destinos, banco: amb.banco }));
  const cab = { 'x-token-sincronia': TOKEN };

  const resposta = await fetch(`${s.url}/api/sincronia/banco`, { headers: cab });
  assert.equal(resposta.status, 200);
  const copia = path.join(amb.dir, 'copia.db');
  fs.writeFileSync(copia, gunzipSync(Buffer.from(await resposta.arrayBuffer())));
  assert.deepEqual(agente.conferirBanco(copia), { pedidos: 3 });
  aberto.close();

  fs.mkdirSync(path.join(amb.destinos.relatorios.pasta, 'Cliente X'), { recursive: true });
  fs.writeFileSync(path.join(amb.destinos.relatorios.pasta, 'Cliente X', 'anomalia.pdf'), 'pdf');
  fs.writeFileSync(path.join(amb.dir, 'segredo.txt'), 'nao');
  const manifesto = await (await fetch(`${s.url}/api/sincronia/manifesto?destino=relatorios`, { headers: cab })).json();
  assert.deepEqual(manifesto.arquivos.map((a: { caminho: string }) => a.caminho), ['Cliente X/anomalia.pdf']);
  const baixar = (caminho: string) =>
    fetch(`${s.url}/api/sincronia/arquivo?${new URLSearchParams({ destino: 'relatorios', caminho })}`, { headers: cab });
  assert.equal(await (await baixar('Cliente X/anomalia.pdf')).text(), 'pdf');
  for (const caminho of ['../../segredo.txt', '..\\..\\segredo.txt', path.join(amb.dir, 'segredo.txt')]) {
    assert.equal((await baixar(caminho)).status, 404, caminho);
  }
  assert.equal(
    (await fetch(`${s.url}/api/sincronia/arquivo?destino=faturamento&caminho=x.xlsx`, { headers: cab })).status,
    400,
  );
  await s.fechar();
});

test('agente: envia só o novo/alterado (mais novo vence entre pastas), depois faz o backup no destino', async () => {
  const amb = ambiente();
  const s = await servir(criarRouterSincronia({ token: TOKEN, destinos: amb.destinos, banco: amb.banco }));
  const origemA = amb.pasta('S/a');
  const origemB = amb.pasta('S/b');
  const fat = amb.pasta('S/fat');
  const agora = Date.now();
  const escrever = (pasta: string, nome: string, texto: string, diasAtras: number) => {
    const arquivo = path.join(pasta, nome);
    fs.writeFileSync(arquivo, texto);
    const data = new Date(agora - diasAtras * 86_400_000);
    fs.utimesSync(arquivo, data, data);
  };
  escrever(origemA, 'Pedido 1.xlsx', 'velho', 2);
  escrever(origemB, 'Pedido 1.xlsx', 'novo', 1);
  escrever(origemA, 'Pedido antigo.xlsx', 'fora da janela', 90);
  escrever(origemA, '~$Pedido 1.xlsx', 'temporario do excel', 0);
  escrever(fat, 'FATURAMENTO ANTIGO.xlsx', 'faturamento', 200);

  const linhas: string[] = [];
  const log = (m: string) => linhas.push(m);
  const cfg = {
    url: s.url,
    token: TOKEN,
    backupDir: path.join(amb.dir, 'backup'),
    diasPedidos: 30,
    manterDiarios: 30,
    manterMensais: 12,
    origens: {
      pedidos: { pastas: [origemA, origemB], extensoes: /\.xlsx$/i, recentes: true },
      faturamento: { pastas: [fat], extensoes: /\.xlsx$/i, recentes: false },
    },
  };
  assert.deepEqual(await agente.enviar(cfg, log), { enviados: 2, falhas: 0 });
  assert.deepEqual(fs.readdirSync(amb.destinos.pedidos.pasta), ['Pedido 1.xlsx']);
  assert.equal(fs.readFileSync(path.join(amb.destinos.pedidos.pasta, 'Pedido 1.xlsx'), 'utf8'), 'novo');
  assert.deepEqual(fs.readdirSync(amb.destinos.faturamento.pasta), ['FATURAMENTO ANTIGO.xlsx']);
  assert.deepEqual(await agente.enviar(cfg, log), { enviados: 0, falhas: 0 });

  fs.writeFileSync(path.join(amb.destinos.clones.pasta, '123.json'), '{"clone":true}');
  fs.writeFileSync(path.join(amb.destinos['anomalias-arquivos'].pasta, 'foto'), 'jpg');
  await agente.backup(cfg, log);
  const bancos = fs.readdirSync(path.join(cfg.backupDir, 'banco'));
  assert.equal(bancos.length, 1);
  assert.match(bancos[0], /^hajan-\d{4}-\d{2}-\d{2}_\d{4}\.db\.gz$/);
  assert.equal(fs.readFileSync(path.join(cfg.backupDir, 'arquivos', 'clones', '123.json'), 'utf8'), '{"clone":true}');
  assert.equal(fs.readFileSync(path.join(cfg.backupDir, 'arquivos', 'anomalias-arquivos', 'foto'), 'utf8'), 'jpg');
  assert.ok(linhas.some((l) => /íntegro/.test(l)));
  await s.fechar();
});

test('rotação: mantém o mais novo de cada dia (30) e de cada mês (12)', () => {
  const nomes: string[] = [];
  for (let i = 0; i < 400; i += 1) {
    const d = new Date(Date.UTC(2026, 11, 3) - i * 86_400_000).toISOString().slice(0, 10);
    nomes.push(`hajan-${d}_0200.db.gz`);
  }
  nomes.push('hajan-2026-12-03_1400.db.gz', 'outro-arquivo.txt');
  const apagar = new Set(agente.bancosParaApagar(nomes, { diarios: 30, mensais: 12 }));
  const ficam = nomes.filter((n) => !apagar.has(n) && n.startsWith('hajan-'));
  assert.ok(ficam.includes('hajan-2026-12-03_1400.db.gz'));
  assert.ok(apagar.has('hajan-2026-12-03_0200.db.gz'));
  assert.ok(!apagar.has('outro-arquivo.txt'));
  assert.equal(new Set(ficam.map((n) => n.slice(6, 16))).size, ficam.length);
  assert.ok(ficam.length >= 30 && ficam.length <= 42, String(ficam.length));
  assert.ok(ficam.includes('hajan-2026-01-31_0200.db.gz'));
});
