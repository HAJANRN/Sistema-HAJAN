import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { deveRegistrar, gravarRegistro, listarRegistro, prepararRegistro } from '../server/base/registro.js';

const banco = () => prepararRegistro(new DatabaseSync(':memory:'));
const base = { quem: 'maria', papel: 'vendas', metodo: 'POST', caminho: '/api/vendas-jbs', status: 201, ip: '10.0.0.1', ms: 12 };

test('grava e lista do mais novo para o mais antigo', () => {
  const db = banco();
  gravarRegistro(db, base);
  gravarRegistro(db, { ...base, metodo: 'DELETE', caminho: '/api/vendas-jbs/3' });
  const { itens } = listarRegistro(db, {});
  assert.deepEqual(itens.map((i) => i.metodo), ['DELETE', 'POST']);
  assert.equal(itens[0].quem, 'maria');
});

test('tempo real: só o que veio depois do último id', () => {
  const db = banco();
  const a = gravarRegistro(db, base);
  gravarRegistro(db, { ...base, caminho: '/api/anomalias' });
  const { itens } = listarRegistro(db, { depois: a.id });
  assert.deepEqual(itens.map((i) => i.caminho), ['/api/anomalias']);
});

test('filtra por equipe e por texto', () => {
  const db = banco();
  gravarRegistro(db, base);
  gravarRegistro(db, { ...base, quem: 'joao', papel: 'logistica', caminho: '/api/orders/5' });
  assert.equal(listarRegistro(db, { equipe: 'logistica' }).itens.length, 1);
  assert.equal(listarRegistro(db, { texto: 'JOAO' }).itens[0].quem, 'joao');
  assert.equal(listarRegistro(db, { texto: 'orders' }).itens.length, 1);
});

test('registra alterações, logins e acessos negados; ignora leituras comuns', () => {
  assert.equal(deveRegistrar('GET', '/api/orders', 200), false);
  assert.equal(deveRegistrar('GET', '/api/usuarios', 403), true);
  assert.equal(deveRegistrar('POST', '/api/entrada', 403), true);
  assert.equal(deveRegistrar('PATCH', '/api/orders/1', 200), true);
  assert.equal(deveRegistrar('POST', '/api/registro', 200), true);
  assert.equal(deveRegistrar('GET', '/api/health', 200), false);
});

test('envio da planilha de estoque: script do Gmail ou token inválido, sem conteúdo', async () => {
  const { quemFez } = (await import('../server/base/registroRoutes.js' as string)) as {
    quemFez: (req: object, res: object, papel: string) => string;
  };
  const req = { originalUrl: '/api/estoque/planilha', headers: {} };
  assert.equal(quemFez(req, { statusCode: 200 }, 'visitante'), 'estoque (script do Gmail)');
  assert.equal(quemFez(req, { statusCode: 400 }, 'visitante'), 'estoque (script do Gmail)');
  assert.equal(quemFez(req, { statusCode: 401 }, 'visitante'), 'estoque (token inválido)');
});

test('envio da tabela de preços também aparece como estoque (script do Gmail)', async () => {
  const { quemFez } = (await import('../server/base/registroRoutes.js' as string)) as {
    quemFez: (req: object, res: object, papel: string) => string;
  };
  const req = { originalUrl: '/api/estoque/precos', headers: {} };
  assert.equal(quemFez(req, { statusCode: 200 }, 'visitante'), 'estoque (script do Gmail)');
  assert.equal(quemFez(req, { statusCode: 401 }, 'visitante'), 'estoque (token inválido)');
});

test('envio do PDF de pedidos: script do Gmail ou token inválido', async () => {
  const { quemFez } = (await import('../server/base/registroRoutes.js' as string)) as {
    quemFez: (req: object, res: object, papel: string) => string;
  };
  const req = { originalUrl: '/api/pedidos-mtz/pdf', headers: {} };
  assert.equal(quemFez(req, { statusCode: 200 }, 'visitante'), 'pedidos (script do Gmail)');
  assert.equal(quemFez(req, { statusCode: 401 }, 'visitante'), 'pedidos (token inválido)');
});
