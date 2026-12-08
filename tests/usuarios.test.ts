import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { atualizarUsuario, autenticarUsuario, buscarAtivo, criarUsuario, listarUsuarios, prepararUsuarios } from '../server/usuarios.js';

const banco = () => prepararUsuarios(new DatabaseSync(':memory:'));
const novo = { usuario: 'Maria.Vendas', nome: 'Pessoa Teste', senha: 'senha123', papel: 'vendas' };

test('cria, lista sem a senha e entra com usuário em qualquer caixa', () => {
  const db = banco();
  const criado = criarUsuario(db, novo);
  assert.equal(criado.usuario, 'maria.vendas');
  const lista = listarUsuarios(db);
  assert.equal(lista.length, 1);
  assert.equal('senha_hash' in lista[0], false);
  assert.deepEqual(autenticarUsuario(db, 'MARIA.VENDAS', 'senha123'), { id: criado.id, papel: 'vendas', sessao: 1 });
  assert.equal(autenticarUsuario(db, 'maria.vendas', 'errada'), null);
});

test('valida equipe, senha curta, usuário repetido e nome reservado', () => {
  const db = banco();
  criarUsuario(db, novo);
  assert.throws(() => criarUsuario(db, { ...novo, usuario: 'outro', papel: 'operacao' }), /equipe/);
  assert.throws(() => criarUsuario(db, { ...novo, usuario: 'outro', senha: '12' }), /senha/);
  assert.throws(() => criarUsuario(db, novo), /já existe/);
  assert.throws(() => criarUsuario(db, { ...novo, usuario: 'admin' }, { reservado: 'admin' }), /já existe/);
});

test('desativar corta o login e a sessão; trocar equipe vale na hora', () => {
  const db = banco();
  const { id } = criarUsuario(db, novo);
  atualizarUsuario(db, id, { papel: 'logistica' });
  assert.deepEqual(buscarAtivo(db, id, 1), { id, papel: 'logistica' });
  atualizarUsuario(db, id, { ativo: false });
  assert.equal(buscarAtivo(db, id, 1), null);
  assert.equal(autenticarUsuario(db, 'maria.vendas', 'senha123'), null);
});

test('nova senha substitui a antiga', () => {
  const db = banco();
  const { id } = criarUsuario(db, novo);
  atualizarUsuario(db, id, { senha: 'outra-senha' });
  assert.equal(buscarAtivo(db, id, 1), null, 'sessão da senha antiga cai');
  assert.ok(buscarAtivo(db, id, 2));
  assert.equal(autenticarUsuario(db, 'maria.vendas', 'senha123'), null);
  assert.ok(autenticarUsuario(db, 'maria.vendas', 'outra-senha'));
});

test('ninguém muda a própria equipe nem se desativa', () => {
  const db = banco();
  const { id } = criarUsuario(db, { ...novo, papel: 'ti' });
  assert.throws(() => atualizarUsuario(db, id, { papel: 'vendas' }, id), /própria/);
  assert.throws(() => atualizarUsuario(db, id, { ativo: false }, id), /própria/);
  assert.equal(atualizarUsuario(db, id, { nome: 'Novo Nome' }, id).nome, 'Novo Nome');
});

test('a pessoa troca a própria senha conferindo a atual', async () => {
  const { trocarPropriaSenha } = await import('../server/usuarios.js');
  const db = banco();
  const { id } = criarUsuario(db, novo);
  assert.throws(() => trocarPropriaSenha(db, id, 'errada', 'nova-senha'), /atual/);
  assert.deepEqual(trocarPropriaSenha(db, id, 'senha123', 'nova-senha'), { id, papel: 'vendas', sessao: 2 });
  assert.ok(autenticarUsuario(db, 'maria.vendas', 'nova-senha'));
});
