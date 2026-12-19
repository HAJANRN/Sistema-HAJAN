import assert from 'node:assert/strict';
import { test } from 'node:test';
import { podeAbrir, primeiraTela } from '../src/acessos.ts';

test('vendas abre pedidos, vendas e logística; não abre financeiro, cadastros nem usuários', () => {
  for (const rota of ['novo-pedido', 'montagem-pcs', 'pedidos-emitidos', 'vendas-jbs', 'cargas', 'anomalias', 'logistica-dashboard'] as const) {
    assert.equal(podeAbrir('vendas', rota), true, rota);
  }
  for (const rota of ['contas-pagar', 'financeiro-dashboard', 'cadastros', 'usuarios'] as const) {
    assert.equal(podeAbrir('vendas', rota), false, rota);
  }
});

test('logística abre a tela de Vendas e não abre cadastros', () => {
  assert.equal(podeAbrir('logistica', 'vendas-jbs'), true);
  assert.equal(podeAbrir('logistica', 'cadastros'), false);
  assert.equal(podeAbrir('logistica', 'cargas'), true);
});

test('administração e TI abrem tudo, inclusive usuários', () => {
  assert.equal(podeAbrir('administracao', 'usuarios'), true);
  assert.equal(podeAbrir('ti', 'contas-receber'), true);
});

test('sem login nada abre; tela guardada proibida cai na primeira permitida', () => {
  assert.equal(podeAbrir('operacao', 'cargas'), false);
  assert.equal(primeiraTela('logistica', 'cadastros'), 'cargas');
  assert.equal(primeiraTela('vendas', 'vendas-jbs'), 'vendas-jbs');
});
