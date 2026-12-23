import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { after, test } from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-chat-'));
process.env.FRIBOI_DATA_DIR = dir;
process.env.FRIBOI_DB = path.join(dir, 'chat.db');
process.env.FRIBOI_SENHA_ARQUIVO = path.join(dir, 'senha-admin.txt');
process.env.FRIBOI_SENHA = 'senha-de-teste';
process.env.FRIBOI_TOKEN_VISITA = 'chave-de-teste-para-assinar-sessoes-chat';
process.env.FRIBOI_TUNEL_TAILSCALE = 'off';
delete process.env.FRIBOI_AUTH;

const acesso = await import('../server/usuarios/acesso.js' as string);
const usuarios = await import('../server/usuarios/usuarios.js' as string);
const sessoes = await import('../server/usuarios/sessoes.js' as string);
const banco = await import('../server/emissor/emissorBanco.js' as string);
const chat = await import('../server/base/chat.js' as string);

const db = banco.gravar();
usuarios.prepararUsuarios(db);
const ana = usuarios.criarUsuario(db, {
  usuario: 'ana.chat',
  nome: 'Ana Costa',
  senha: 'senha-forte-123',
  papel: 'vendas',
});
const bruno = usuarios.criarUsuario(db, {
  usuario: 'bruno.chat',
  nome: 'Bruno Lima',
  senha: 'senha-forte-123',
  papel: 'logistica',
});
const terceiro = usuarios.criarUsuario(db, {
  usuario: 'caio.chat',
  nome: 'Caio Souza',
  senha: 'senha-forte-123',
  papel: 'ti',
});
const armazemSessoes = sessoes.criarArmazemDeSessoes(db);
acesso.definirArmazemDeSessoes(() => armazemSessoes);
const cookies = new Map([
  [ana.id, acesso.headerCookieSessaoLocal(armazemSessoes.criar({ usuarioId: ana.id, trocarSenha: false })).split(';')[0]],
  [bruno.id, acesso.headerCookieSessaoLocal(armazemSessoes.criar({ usuarioId: bruno.id, trocarSenha: false })).split(';')[0]],
  [terceiro.id, acesso.headerCookieSessaoLocal(armazemSessoes.criar({ usuarioId: terceiro.id, trocarSenha: false })).split(';')[0]],
]);

const app = express();
app.use(express.json({ limit: '64kb' }));
app.use('/api/chat', chat.router);
const servidor = app.listen(0, '127.0.0.1');
await new Promise<void>((resolver) => servidor.once('listening', resolver));
const url = `http://127.0.0.1:${(servidor.address() as { port: number }).port}`;
const cookie = (id: number) => cookies.get(id);
const requisicao = (id: number, rota: string, init: RequestInit = {}) =>
  fetch(`${url}${rota}`, {
    ...init,
    headers: {
      Cookie: cookie(id),
      ...(init.headers ?? {}),
    },
  });

after(async () => {
  servidor.closeAllConnections();
  await new Promise<void>((resolver, rejeitar) => {
    servidor.close((erro: Error | undefined) => erro ? rejeitar(erro) : resolver());
  });
  banco.fechar();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('conversa, leitura, digitação e anexos respeitam os participantes', async () => {
  const diretorio = await requisicao(ana.id, '/api/chat/pessoas');
  assert.equal(diretorio.status, 200);
  const pessoas = await diretorio.json();
  assert.deepEqual(pessoas.pessoas.map((pessoa: { id: string }) => pessoa.id), [`u:${bruno.id}`, `u:${terceiro.id}`, 'admin']);

  const criada = await requisicao(ana.id, '/api/chat/conversas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pessoaId: `u:${bruno.id}` }),
  });
  assert.equal(criada.status, 200);
  const conversa = await criada.json();

  const enviada = await requisicao(ana.id, `/api/chat/conversas/${conversa.id}/mensagens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ texto: 'Documento para conferir' }),
  });
  assert.equal(enviada.status, 201);

  const eventos = await requisicao(ana.id, '/api/chat/eventos');
  assert.ok(eventos.headers.get('content-type')?.startsWith('text/event-stream'));
  const leitorEventos = eventos.body?.getReader();
  assert.ok(leitorEventos);
  try {
    await leitorEventos.read();
    const proximaAtualizacao = leitorEventos.read();
    const respostaEmTempoReal = await requisicao(bruno.id, `/api/chat/conversas/${conversa.id}/mensagens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texto: 'Chegou aqui' }),
    });
    assert.equal(respostaEmTempoReal.status, 201);
    let timer: NodeJS.Timeout;
    const atualizacao = await Promise.race([
      proximaAtualizacao,
      new Promise<never>((_, rejeitar) => {
        timer = setTimeout(() => rejeitar(new Error('evento SSE não chegou')), 1000);
      }),
    ]).finally(() => clearTimeout(timer));
    assert.match(new TextDecoder().decode(atualizacao.value), /event: chat/);
  } finally {
    await leitorEventos.cancel().catch(() => undefined);
  }

  const listaBruno = await requisicao(bruno.id, '/api/chat/conversas');
  assert.equal((await listaBruno.json()).conversas[0].naoLidas, 1);
  const negada = await requisicao(terceiro.id, `/api/chat/conversas/${conversa.id}/mensagens`);
  assert.equal(negada.status, 404);

  const lendo = await requisicao(bruno.id, `/api/chat/conversas/${conversa.id}/mensagens`);
  assert.equal(lendo.status, 200);
  const mensagensLidas = await requisicao(ana.id, `/api/chat/conversas/${conversa.id}/mensagens`);
  assert.ok((await mensagensLidas.json()).mensagens[0].lidaEm);

  const digitacao = await requisicao(bruno.id, `/api/chat/conversas/${conversa.id}/digitando`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ digitando: true }),
  });
  assert.equal(digitacao.status, 200);
  const indicador = await requisicao(ana.id, `/api/chat/conversas/${conversa.id}/digitando`);
  assert.deepEqual((await indicador.json()).pessoas, ['Bruno Lima']);

  const arquivo = Buffer.from('chat attachment content');
  const anexo = await requisicao(ana.id, `/api/chat/conversas/${conversa.id}/anexos?nome=relatorio.txt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'X-File-Type': 'text/plain' },
    body: arquivo,
  });
  assert.equal(anexo.status, 201);
  const mensagemAnexo = (await anexo.json()).mensagem;
  assert.equal(mensagemAnexo.anexo.nome, 'relatorio.txt');

  const baixado = await requisicao(bruno.id, mensagemAnexo.anexo.url);
  assert.equal(baixado.status, 200);
  assert.deepEqual(Buffer.from(await baixado.arrayBuffer()), arquivo);
  const downloadNegado = await requisicao(terceiro.id, mensagemAnexo.anexo.url);
  assert.equal(downloadNegado.status, 404);
});
