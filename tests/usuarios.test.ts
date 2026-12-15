import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { atualizarUsuario, autenticarUsuario, buscarAtivo, criarUsuario, listarUsuarios, prepararUsuarios } from '../server/usuarios.js';

const banco = () => prepararUsuarios(new DatabaseSync(':memory:'));
const novo = { usuario: 'Maria.Vendas', nome: 'Pessoa Teste', senha: 'Senha-Forte-123', papel: 'vendas' };

test('cria, lista sem a senha e entra com usuário em qualquer caixa', () => {
  const db = banco();
  const criado = criarUsuario(db, novo);
  assert.equal(criado.usuario, 'maria.vendas');
  const lista = listarUsuarios(db);
  assert.equal(lista.length, 1);
  assert.equal('senha_hash' in lista[0], false);
  assert.deepEqual(autenticarUsuario(db, 'MARIA.VENDAS', 'Senha-Forte-123'), { id: criado.id, papel: 'vendas', sessao: 1 });
  assert.equal(autenticarUsuario(db, 'maria.vendas', 'errada'), null);
});

test('valida equipe, senha curta, usuário repetido e nome reservado', () => {
  const db = banco();
  criarUsuario(db, novo);
  assert.throws(() => criarUsuario(db, { ...novo, usuario: 'outro', papel: 'operacao' }), /equipe/);
  assert.throws(() => criarUsuario(db, { ...novo, usuario: 'outro', senha: 'abc123' }), /senha/);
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
  assert.equal(autenticarUsuario(db, 'maria.vendas', 'Senha-Forte-123'), null);
});

test('nova senha substitui a antiga', () => {
  const db = banco();
  const { id } = criarUsuario(db, novo);
  atualizarUsuario(db, id, { senha: 'Outra-Senha-456' });
  assert.equal(buscarAtivo(db, id, 1), null, 'sessão da senha antiga cai');
  assert.ok(buscarAtivo(db, id, 2));
  assert.equal(autenticarUsuario(db, 'maria.vendas', 'Senha-Forte-123'), null);
  assert.ok(autenticarUsuario(db, 'maria.vendas', 'Outra-Senha-456'));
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
  assert.throws(() => trocarPropriaSenha(db, id, 'errada', 'Nova-Senha-789'), /atual/);
  assert.deepEqual(trocarPropriaSenha(db, id, 'Senha-Forte-123', 'Nova-Senha-789'), { id, papel: 'vendas', sessao: 2 });
  assert.ok(autenticarUsuario(db, 'maria.vendas', 'Nova-Senha-789'));
});

test('conta com senha antiga e fraca continua entrando; a nova senha passa pela política', () => {
  const db = banco();
  const salt = randomBytes(16);
  const hash = `scrypt$${salt.toString('hex')}$${scryptSync('abc123', salt, 64).toString('hex')}`;
  const agora = new Date().toISOString();
  db.prepare(
    'INSERT INTO usuarios (usuario, nome, papel, senha_hash, ativo, criado_em, atualizado_em) VALUES (?, ?, ?, ?, 1, ?, ?)',
  ).run('joao.antigo', 'Pessoa Antiga', 'vendas', hash, agora, agora);
  assert.ok(autenticarUsuario(db, 'joao.antigo', 'abc123'));
  const { id } = db.prepare('SELECT id FROM usuarios WHERE usuario = ?').get('joao.antigo') as { id: number };
  assert.throws(() => atualizarUsuario(db, id, { senha: 'joao.antigo1' }), /nome de usuário/);
});
