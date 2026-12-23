import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import vm from 'node:vm';
import express from 'express';
import { after, test } from 'node:test';
import { planilhaAp, planilhaTitulos } from './fixturaAbatimento.ts';

const { prepararAbatimentos, painel } = await import('../server/abatimentos/abatimentos.js' as string);
const { prepararCadastros } = await import('../server/cadastros/cadastros.js' as string);
const { criarRouterAbatimentosScript } = await import('../server/abatimentos/abatimentosGmailRoutes.js' as string);

const TOKEN = 'x'.repeat(32);
const db = prepararAbatimentos(prepararCadastros(new DatabaseSync(':memory:')));
const app = express();
app.use('/gmail', criarRouterAbatimentosScript({ token: TOKEN, banco: () => db }));
app.use('/sem-token', criarRouterAbatimentosScript({ token: '', banco: () => db }));
const servidor = app.listen(0, '127.0.0.1');
await new Promise<void>((resolver) => servidor.once('listening', resolver));
const base = `http://127.0.0.1:${(servidor.address() as { port: number }).port}`;
after(() => {
  servidor.closeAllConnections();
  servidor.close();
});

const enviar = (data: string, token = TOKEN, caminho = '/gmail/ap', saldo = 10) =>
  fetch(base + caminho, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'x-token-estoque': token, 'x-email-data': data },
    body: new Uint8Array(planilhaAp([{ saldo }])),
  });
const disponivel = () => painel(db, '2026-12-16').grupos[0]?.disponivel ?? 0;

test('só entra com o token; sem token configurado a rota não existe', async () => {
  assert.equal((await enviar('2026-12-16T11:00:00Z', 'errado')).status, 401);
  assert.equal((await enviar('2026-12-16T11:00:00Z', TOKEN, '/sem-token/ap')).status, 404);
  assert.equal(disponivel(), 0);
});

test('guarda com a data do e-mail e ignora um e-mail mais antigo', async () => {
  assert.equal((await enviar('2026-12-16T11:00:00Z')).status, 200);
  assert.equal(painel(db, '2026-12-16').importadas.ap, '2026-12-16T11:00:00.000Z');
  const antigo = await enviar('2026-12-15T11:00:00Z', TOKEN, '/gmail/ap', 99);
  assert.equal(antigo.status, 200);
  assert.deepEqual(await antigo.json(), { ok: true, ignorada: true });
  assert.equal(disponivel(), 1000);
});

test('data inválida ou no futuro não trava as próximas; tipo desconhecido é 404', async () => {
  assert.equal((await enviar('ontem')).status, 400);
  assert.equal((await enviar('2099-01-01T00:00:00Z')).status, 200);
  assert.ok(painel(db, '2026-12-16').importadas.ap < '2098');
  assert.equal((await enviar('2026-12-16T11:00:00Z', TOKEN, '/gmail/outra')).status, 404);
});

const corpo = (caminho: string, data: string, arquivo: Buffer) =>
  fetch(`${base}/gmail/${caminho}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'x-token-estoque': TOKEN, 'x-email-data': data },
    body: new Uint8Array(arquivo),
  });

test('AP sem nenhuma linha da HAJAN limpa o que estava; posição vazia é recusada', async () => {
  const depois = () => new Date().toISOString();
  assert.equal((await corpo('ap', depois(), planilhaAp([{ representante: 999 }]))).status, 200);
  assert.deepEqual(painel(db, '2026-12-16').grupos, []);
  assert.equal((await corpo('titulos', depois(), planilhaTitulos([{ representante: 999 }]))).status, 400);
});

const CODIGO = () => fs.readFileSync(new URL('../scripts/apps-script/abatimentos-gmail.gs', import.meta.url), 'utf8');
interface Msg { data: number; assunto: string; anexos: string[]; de?: string }

function rodar(caixa: Msg[], resposta = 200) {
  const envios: { url: string; data: string }[] = [];
  const guardado = new Map<string, string>();
  const contexto: Record<string, unknown> = {
    console: { log: () => {} },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (c: string) => guardado.get(c) ?? null, setProperty: (c: string, v: string) => guardado.set(c, v) }),
    },
    GmailApp: {
      search: (busca: string) =>
        caixa
          .filter((m) => busca.includes(m.assunto))
          .map((m) => ({
            getMessages: () => [
              {
                getFrom: () => m.de ?? 'Alguém <alguem@friboi.com.br>',
                getDate: () => new Date(m.data),
                getAttachments: () => m.anexos.map((nome) => ({ getName: () => nome, getBytes: () => [1] })),
              },
            ],
          })),
    },
    UrlFetchApp: {
      fetch: (url: string, opcoes: { headers: Record<string, string> }) => {
        envios.push({ url, data: opcoes.headers['x-email-data'] });
        return { getResponseCode: () => resposta, getContentText: () => '' };
      },
    },
  };
  vm.createContext(contexto);
  vm.runInContext(`${CODIGO()}\nABAT_CONFIG.URL = 'https://s.test/api/abatimentos-gmail'; ABAT_CONFIG.TOKEN = 'tok';`, contexto);
  const chamar = () => vm.runInContext('enviarAbatimentos()', contexto);
  chamar();
  return { envios, chamar };
}

const posicao = (data: number, de?: string): Msg => ({
  data,
  de,
  assunto: 'POSIÇÃO TÍTULO',
  anexos: ['AP´S DISPONIVEIS.xlsx', 'CARTEIRA DE TERCEIRO - DIVISÃO 1.xlsx', 'POSIÇÃO DE TÍTULO - OUTRO CLIENTE.xlsx', 'POSIÇÃO DE TÍTULO - HAJAN.xlsx'],
});
const ra: Msg = { data: 5000, assunto: 'RAs Assinatura', anexos: ['RA aguardando Assinatura e XML sem Processo.xlsx'] };

test('script: manda as três planilhas certas, uma vez, e deixa a posição de um cliente só e a carteira de fora', () => {
  const { envios, chamar } = rodar([posicao(1000), posicao(2000), ra]);
  assert.deepEqual(envios.map((e) => [e.url.split('/').pop(), e.data]), [
    ['ap', new Date(2000).toISOString()],
    ['titulos', new Date(2000).toISOString()],
    ['ra', new Date(5000).toISOString()],
  ]);
  chamar();
  assert.equal(envios.length, 3);
});

test('script: nome com data no fim continua valendo', () => {
  const datada: Msg = { data: 1000, assunto: 'POSIÇÃO TÍTULO', anexos: ['AP´S DISPONIVEIS 17-12.xlsx', 'POSIÇÃO DE TÍTULO - HAJAN 17-12.xlsx'] };
  assert.equal(rodar([datada]).envios.length, 2);
});

test('script: remetente de fora não vale; recusa do sistema é tentada de novo', () => {
  assert.equal(rodar([posicao(1000, 'X <x@friboi.com.br.golpe.com>')]).envios.length, 0);
  const { envios, chamar } = rodar([ra], 500);
  chamar();
  assert.equal(envios.length, 2);
});
