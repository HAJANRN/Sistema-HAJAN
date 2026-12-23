import assert from 'node:assert/strict';
import { test } from 'node:test';
import { montarPis } from '../server/vendas/piVendas.js';

// Dados fictícios.
const venda = {
  embarque: '2026-12-10',
  clientes: [
    { terceiro: '101', nome: 'CLIENTE UM', loja: '', pedido_cliente: 'PC-1' },
    { terceiro: '202', nome: 'CLIENTE DOIS', loja: '', pedido_cliente: '' },
  ],
  itens: [
    { codigo: '815', nome: 'PRODUTO KG', preco: 20, unidade_cod: '1', unidade: 'kg', qtds: [100, 0] },
    { codigo: '900', nome: 'PRODUTO CX PRECO KG', preco: 10, unidade_cod: '4', unidade: 'cx', qtds: [3, 2] },
    { codigo: '950', nome: 'PRODUTO CX PRECO CX', preco: 50, unidade_cod: '51', unidade: 'cx', qtds: [0, 4] },
  ],
};
const base = {
  clientes: new Map([['101', { nome: 'CLIENTE UM LTDA', cnpj: '11.222.333/0001-81', prazo: '21 DIAS' }]]),
  produtos: new Map([['900', { peso: 15 }], ['950', { peso: 12 }]]),
};

test('gera um PI por cliente com quantidade, só com os itens dele', () => {
  const pis = montarPis(venda, base);
  assert.equal(pis.length, 2);
  assert.deepEqual(pis[0].itens.map((i) => i.codigo), ['815', '900']);
  assert.deepEqual(pis[1].itens.map((i) => i.codigo), ['900', '950']);
});

test('calcula valor e kg conforme o código de unidade', () => {
  const [um, dois] = montarPis(venda, base);
  assert.deepEqual(um.itens[0], { codigo: '815', produto: 'PRODUTO KG', quantidade: '100 kg', preco: 20, kg: 100, total: 2000 });
  assert.deepEqual(um.itens[1], { codigo: '900', produto: 'PRODUTO CX PRECO KG', quantidade: '3 cx', preco: 10, kg: 45, total: 450 });
  assert.equal(um.totalValor, 2450);
  assert.equal(um.totalKg, 145);
  assert.deepEqual(dois.itens[1], { codigo: '950', produto: 'PRODUTO CX PRECO CX', quantidade: '4 cx', preco: 50, kg: 48, total: 200 });
});

test('usa os dados do cadastro do cliente e cai no nome da venda quando não há cadastro', () => {
  const [um, dois] = montarPis(venda, base);
  assert.deepEqual(um.cliente, { codigo: '101', nome: 'CLIENTE UM LTDA', cnpj: '11.222.333/0001-81', prazo: '21 DIAS', pedidoCliente: 'PC-1' });
  assert.equal(dois.cliente.nome, 'CLIENTE DOIS');
  assert.equal(dois.cliente.cnpj, '');
});

test('caixa com preço em kg sem peso cadastrado fica sem valor, sem inventar', () => {
  const [um] = montarPis(venda, { ...base, produtos: new Map() });
  assert.equal(um.itens[1].kg, null);
  assert.equal(um.itens[1].total, null);
  assert.equal(um.semPeso, true);
});
