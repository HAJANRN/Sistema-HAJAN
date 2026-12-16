import assert from 'node:assert/strict';
import { test } from 'node:test';
import { podeAbrir, primeiraTela } from '../src/acessos.ts';

test('vendas abre pedidos, vendas e logística; não abre financeiro, cadastros nem usuários', () => {
  for (const rota of ['novo-pedido', 'montagem-pcs', 'pedidos-emitidos', 'vendas-jbs', 'pi-carteira', 'cargas', 'anomalias', 'logistica-dashboard'] as const) {
    assert.equal(podeAbrir('vendas', rota), true, rota);
  }
  for (const rota of ['contas-pagar', 'financeiro-dashboard', 'cadastros', 'usuarios'] as const) {
    assert.equal(podeAbrir('vendas', rota), false, rota);
  }
});

test('logística não abre a tela de Vendas', () => {
  assert.equal(podeAbrir('logistica', 'vendas-jbs'), false);
  assert.equal(podeAbrir('logistica', 'pi-carteira'), false);
  assert.equal(podeAbrir('logistica', 'cargas'), true);
});

test('administração e TI abrem tudo, inclusive usuários', () => {
  assert.equal(podeAbrir('administracao', 'usuarios'), true);
  assert.equal(podeAbrir('ti', 'contas-receber'), true);
});

test('sem login nada abre; tela guardada proibida cai na primeira permitida', () => {
  assert.equal(podeAbrir('operacao', 'cargas'), false);
  assert.equal(primeiraTela('logistica', 'vendas-jbs'), 'cargas');
  assert.equal(primeiraTela('vendas', 'vendas-jbs'), 'vendas-jbs');
});
