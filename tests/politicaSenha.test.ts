import assert from 'node:assert/strict';
import { test } from 'node:test';

const { problemaDaSenha, SENHA_MIN } = await import('../server/usuarios/politicaSenha.js' as string);

test('o mínimo é 10 caracteres', () => {
  assert.equal(SENHA_MIN, 10);
  assert.match(problemaDaSenha('curta1A'), /10 caracteres/);
  assert.match(problemaDaSenha(undefined), /10 caracteres/);
});

test('recusa senha de um tipo só de caractere', () => {
  assert.match(problemaDaSenha('1234567890'), /senha precisa/);
  assert.match(problemaDaSenha('1234567890'), /tipos|letras|números/);
  assert.match(problemaDaSenha('aaaaaaaaaa'), /senha precisa/);
});

test('recusa senhas comuns, sem diferenciar caixa', () => {
  assert.match(problemaDaSenha('senha12345'), /comum/);
  assert.match(problemaDaSenha('hajan12345'), /comum/);
  assert.match(problemaDaSenha('Hajan12345'), /comum/);
});

test('recusa senha que contém o nome de usuário', () => {
  assert.match(problemaDaSenha('maria.vendas1', 'maria.vendas'), /nome de usuário/);
  assert.match(problemaDaSenha('Maria.Vendas1', 'maria.vendas'), /nome de usuário/);
});

test('recusa poucos caracteres distintos', () => {
  assert.match(problemaDaSenha('aaaaaaaaaaaaaaaaaaaa'), /variados/);
});

test('aceita frase longa e senha variada', () => {
  assert.equal(problemaDaSenha('minha casa fica na rua dos ipês'), null);
  assert.equal(problemaDaSenha('Cavalo-Azul-77'), null);
});

test('recusa mais de 128 caracteres', () => {
  assert.match(problemaDaSenha('aB3-'.repeat(32) + 'x'), /128/);
  assert.equal(problemaDaSenha('aB3-'.repeat(32)), null);
});

test('toda mensagem começa com "a senha precisa"', () => {
  for (const s of ['x', '1234567890', 'senha12345', 'aaaaaaaaaaaaaaaaaaaa']) {
    assert.match(problemaDaSenha(s), /^a senha precisa/);
  }
});
