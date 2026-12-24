import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { montarApi } from './helpers.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-substituir-'));
const salt = randomBytes(16);
fs.writeFileSync(path.join(dir, 'senha.txt'), `scrypt$${salt.toString('hex')}$${scryptSync('senha-mestre', salt, 64).toString('hex')}\n`);
process.env.FRIBOI_TUNEL_TAILSCALE = 'off';
process.env.FRIBOI_SENHA_ARQUIVO = path.join(dir, 'senha.txt');
process.env.FRIBOI_TOKEN_VISITA = 'chave-de-teste-substituir-pedido';
delete process.env.FRIBOI_AUTH;

const api = await montarApi();
after(() => api.fechar());
const acesso = await import('../server/usuarios/acesso.js' as string);
const { criarArmazemDeSessoes } = await import('../server/usuarios/sessoes.js' as string);
const armazem = criarArmazemDeSessoes(new DatabaseSync(':memory:'));
acesso.definirArmazemDeSessoes(() => armazem);
const contas = new Map([[1, 'logistica'], [2, 'vendas'], [3, 'ti']]);
acesso.definirResolvedorUsuario((id: number) => (contas.has(id) ? { id, papel: contas.get(id) } : null));

const hoje = new Date().toLocaleDateString('sv-SE');
const produto = { codigo: 'T-PÇS', descricao: 'TESTE', qtd: 100, unidade: 'kg', peso: 1, preco: 5, prazo: '7', categoria: 'PÇS' };
const enviar = async (usuarioId: number, numero: string, mais: Record<string, unknown> = {}) => {
  const cookie = acesso.headerCookieSessaoLocal(armazem.criar({ usuarioId, trocarSenha: false })).split(';')[0];
  const resposta = await fetch(`${api.url}/api/emissor/pedidos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie },
    body: JSON.stringify({
      numero, atencao: 'x', local: 'Natal', unidade: 'MRB - MARABÁ', dataEmissao: hoje, dataEmbarque: hoje, dataEntrega: hoje,
      entregas: [{ cliente: 'LOJA UM (123)', operacao: 9, destino: '', produtos: [produto] }], ...mais,
    }),
  });
  return { status: resposta.status, corpo: (await resposta.json()) as { error?: string } };
};

test('quem gerou refaz o próprio pedido; outra pessoa da operação não substitui', async () => {
  assert.equal((await enviar(1, '66001')).status, 200);
  assert.equal((await enviar(1, '66001', { substituir: true })).status, 200);
  const outra = await enviar(2, '66001', { substituir: true });
  assert.equal(outra.status, 403);
  assert.match(outra.corpo.error ?? '', /TI ou a Administração/);
  assert.equal((await enviar(2, '66001')).status, 403);
});

test('TI substitui qualquer pedido, e quem gerou antes não refaz por cima', async () => {
  assert.equal((await enviar(1, '66002')).status, 200);
  assert.equal((await enviar(3, '66002', { substituir: true })).status, 200);
  assert.equal((await enviar(1, '66002', { substituir: true })).status, 403);
});

test('passada uma hora, nem quem gerou substitui', async () => {
  assert.equal((await enviar(1, '66003')).status, 200);
  const db = new DatabaseSync(api.db);
  db.prepare('UPDATE emissor_pedidos_autores SET em = ? WHERE numero = ?').run(new Date(Date.now() - 61 * 60_000).toISOString(), '66003');
  db.close();
  assert.equal((await enviar(1, '66003', { substituir: true })).status, 403);
});

test('quem gerou um pedido com PÇS e CXS consegue refazer', async () => {
  const entregas = [{ cliente: 'LOJA UM (123)', operacao: 9, destino: '', produtos: [produto, { ...produto, codigo: 'T-CXS', categoria: 'CXS' }] }];
  assert.equal((await enviar(1, '66004', { entregas })).status, 200);
  assert.equal((await enviar(1, '66004', { entregas, substituir: true })).status, 200);
  assert.equal((await enviar(2, '66004', { entregas, substituir: true })).status, 403);
});

test('um pedido novo com duas categorias não passa por cima da que é de outra pessoa', async () => {
  const cxs = { ...produto, codigo: 'T-CXS', categoria: 'CXS' };
  const com = (produtos: unknown[]) => ({ emitirMesmoAssim: true, entregas: [{ cliente: 'LOJA UM (123)', operacao: 9, destino: '', produtos }] });
  assert.equal((await enviar(1, '66005', com([cxs]))).status, 200);
  assert.equal((await enviar(2, '66005', com([produto, cxs]))).status, 403);
  assert.equal((await enviar(2, '66005', { ...com([produto, cxs]), substituir: true })).status, 403);
});

test('dois envios ao mesmo tempo: só um fica com o número', async () => {
  const [a, b] = await Promise.all([enviar(1, '66006'), enviar(2, '66006')]);
  assert.deepEqual([a.status, b.status].sort(), [200, 403]);
});

test('o nome digitado no corpo não vale como identidade', async () => {
  assert.equal((await enviar(1, '66007')).status, 200);
  assert.equal((await enviar(2, '66007', { substituir: true, usuario: 'conta:1', quem: 'conta:1' })).status, 403);
});
