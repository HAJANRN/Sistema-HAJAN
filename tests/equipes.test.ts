import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ehEquipe, podeAcessarApi } from '../server/usuarios/equipes.js';

const casos: [string, string, string, boolean][] = [
  ['vendas', 'GET', '/vendas-jbs', true],
  ['logistica', 'GET', '/vendas-jbs', true],
  ['vendas', 'POST', '/pi-carteira/pdf', true],
  ['logistica', 'POST', '/pi-carteira', true],
  ['vendas', 'GET', '/estoque', true],
  ['vendas', 'GET', '/pedidos-mtz/sugestoes', true],
  ['logistica', 'GET', '/pedidos-mtz/sugestoes', true],
  ['logistica', 'POST', '/pedidos-mtz/manual', true],
  ['vendas', 'POST', '/pedidos-mtz/manual', true],
  ['vendas', 'GET', '/estoque/disponivel', true],
  ['vendas', 'POST', '/estoque/manual', true],
  ['vendas', 'POST', '/estoque/manual-precos', true],
  ['logistica', 'GET', '/estoque/disponivel', true],
  ['logistica', 'GET', '/orders', true],
  ['vendas', 'PATCH', '/orders/7/deliveries/1', true],
  ['logistica', 'POST', '/emissor/pedidos', true],
  ['vendas', 'GET', '/montagem-pcs', true],
  ['logistica', 'GET', '/status', true],
  ['vendas', 'GET', '/cadastros/clientes', true],
  ['vendas', 'POST', '/cadastros/clientes', false],
  ['logistica', 'POST', '/cadastros/produtos', false],
  ['ti', 'POST', '/cadastros/produtos', true],
  ['administracao', 'PATCH', '/cadastros/lojas/3', true],
  ['vendas', 'PATCH', '/cadastros/clientes/3', false],
  ['vendas', 'DELETE', '/cadastros/clientes/3', false],
  ['logistica', 'POST', '/cadastros/importar', false],
  ['logistica', 'POST', '/emissor/importar', false],
  ['logistica', 'GET', '/settings', true],
  ['logistica', 'PUT', '/settings', false],
  ['vendas', 'POST', '/rescan', false],
  ['vendas', 'POST', '/servidor/reiniciar', false],
  ['logistica', 'GET', '/usuarios', false],
  ['logistica', 'GET', '/rota-que-nao-existe', false],
  ['ti', 'GET', '/usuarios', true],
  ['ti', 'POST', '/servidor/reiniciar', true],
  ['administracao', 'PUT', '/settings', true],
  ['administracao', 'GET', '/rota-que-nao-existe', true],
  ['operacao', 'GET', '/orders', false],
  ['logistica', 'GET', '/Usuarios', false],
  ['logistica', 'GET', '/VENDAS-JBS/', true],
  ['vendas', 'POST', '//cadastros//importar', false],
  ['vendas', 'POST', '/Cadastros/Importar/', false],
  ['logistica', 'GET', '/%55suarios', false],
];

for (const [papel, metodo, caminho, esperado] of casos) {
  test(`${papel} ${metodo} ${caminho} → ${esperado ? 'pode' : 'bloqueado'}`, () => {
    assert.equal(podeAcessarApi(papel, metodo, caminho), esperado);
  });
}

test('só as quatro equipes valem como login', () => {
  assert.deepEqual(['administracao', 'ti', 'logistica', 'vendas', 'operacao', ''].map(ehEquipe), [true, true, true, true, false, false]);
});

test('qualquer equipe pode trocar a própria senha', () => {
  assert.equal(podeAcessarApi('vendas', 'POST', '/minha-senha'), true);
  assert.equal(podeAcessarApi('logistica', 'POST', '/minha-senha'), true);
});

test('qualquer equipe lê as próprias notificações', () => {
  assert.equal(podeAcessarApi('vendas', 'GET', '/notificacoes'), true);
  assert.equal(podeAcessarApi('logistica', 'POST', '/notificacoes/lidas'), true);
});

test('logística e vendas usam as prorrogações', () => {
  for (const papel of ['logistica', 'vendas']) {
    assert.equal(podeAcessarApi(papel, 'GET', '/prorrogacoes'), true, papel);
    assert.equal(podeAcessarApi(papel, 'POST', '/prorrogacoes/1/respondida'), true, papel);
  }
});

test('registro de atividade só para Administração e TI', () => {
  assert.equal(podeAcessarApi('ti', 'GET', '/registro'), true);
  assert.equal(podeAcessarApi('vendas', 'GET', '/registro'), false);
  assert.equal(podeAcessarApi('logistica', 'GET', '/registro'), false);
});

test('as quatro equipes encerram as outras sessões da própria conta', () => {
  for (const papel of ['administracao', 'ti', 'logistica', 'vendas']) {
    assert.equal(podeAcessarApi(papel, 'POST', '/sessoes/encerrar-outras'), true, papel);
  }
});
