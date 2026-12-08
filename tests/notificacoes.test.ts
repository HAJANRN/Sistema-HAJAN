import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { criarNotificacao, listarNotificacoes, marcarLidas, prepararNotificacoes } from '../server/notificacoes.js';

const banco = () => prepararNotificacoes(new DatabaseSync(':memory:'));

test('cada equipe vê só as notificações dela (e as de todos)', () => {
  const db = banco();
  criarNotificacao(db, { titulo: 'Para todos', mensagem: 'x' });
  criarNotificacao(db, { titulo: 'Só vendas', mensagem: 'y', equipes: ['vendas'] });
  assert.deepEqual(listarNotificacoes(db, { papel: 'logistica', leitor: 'u-1' }).itens.map((n) => n.titulo), ['Para todos']);
  assert.equal(listarNotificacoes(db, { papel: 'vendas', leitor: 'u-2' }).itens.length, 2);
  assert.equal(listarNotificacoes(db, { papel: 'administracao', leitor: 'admin' }).itens.length, 2);
});

test('lida vale por pessoa', () => {
  const db = banco();
  const n = criarNotificacao(db, { titulo: 'Aviso', mensagem: 'z', rota: 'cargas' });
  assert.equal(listarNotificacoes(db, { papel: 'vendas', leitor: 'u-1' }).naoLidas, 1);
  marcarLidas(db, 'u-1', [n.id]);
  const lista = listarNotificacoes(db, { papel: 'vendas', leitor: 'u-1' });
  assert.equal(lista.naoLidas, 0);
  assert.equal(lista.itens[0].lida, true);
  assert.equal(lista.itens[0].rota, 'cargas');
  assert.equal(listarNotificacoes(db, { papel: 'vendas', leitor: 'u-2' }).naoLidas, 1);
});

test('marcar todas e título obrigatório', () => {
  const db = banco();
  criarNotificacao(db, { titulo: 'A', mensagem: '' });
  criarNotificacao(db, { titulo: 'B', mensagem: '' });
  marcarLidas(db, 'admin', null, 'administracao');
  assert.equal(listarNotificacoes(db, { papel: 'administracao', leitor: 'admin' }).naoLidas, 0);
  assert.throws(() => criarNotificacao(db, { titulo: ' ', mensagem: '' }), /título/);
});
