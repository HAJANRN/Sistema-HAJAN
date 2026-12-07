import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  adicionarCliente,
  adicionarItem,
  clientePeloCodigo,
  codigoDigitado,
  MAX_CLIENTES,
  paraFormulario,
  produtoPeloCodigo,
  removerCliente,
  removerItem,
  totalCliente,
  totalVenda,
  vendaVazia,
} from '../src/vendas/venda.ts';

test('adicionar e remover cliente mantém uma quantidade por cliente', () => {
  let venda = vendaVazia('2026-12-07');
  venda = adicionarCliente(venda);
  assert.equal(venda.clientes.length, 2);
  assert.deepEqual(venda.itens[0].qtds, [0, 0]);
  venda = { ...venda, itens: [{ ...venda.itens[0], qtds: [10, 20] }] };
  venda = removerCliente(venda, 0);
  assert.deepEqual(venda.itens[0].qtds, [20]);
  assert.equal(removerCliente(venda, 0).clientes.length, 1, 'sempre sobra um cliente');
});

test('não passa do limite de clientes do modelo', () => {
  let venda = vendaVazia('2026-12-07');
  for (let i = 0; i < 15; i++) venda = adicionarCliente(venda);
  assert.equal(venda.clientes.length, MAX_CLIENTES);
});

test('remover o último produto deixa uma linha vazia', () => {
  const venda = removerItem(vendaVazia('2026-12-07'), 0);
  assert.equal(venda.itens.length, 1);
  assert.equal(adicionarItem(venda).itens.length, 2);
});

test('totais por cliente e da venda', () => {
  let venda = adicionarCliente(vendaVazia('2026-12-07'));
  venda = adicionarItem(venda);
  venda = { ...venda, itens: [{ ...venda.itens[0], qtds: [2000, 0] }, { ...venda.itens[1], qtds: [0, 800] }] };
  assert.equal(totalCliente(venda, 0), 2000);
  assert.equal(totalCliente(venda, 1), 800);
  assert.equal(totalVenda(venda), 2800);
});

test('acha produto e cliente pelo código digitado', () => {
  const produtos = [{ codigo: '815', descricao: 'PRODUTO TESTE', rotulo: '815 - PRODUTO TESTE', unidade: 'kg', peso: 0, categoria: '' }];
  assert.equal(produtoPeloCodigo(produtos, '815 - PRODUTO TESTE')?.descricao, 'PRODUTO TESTE');
  assert.equal(produtoPeloCodigo(produtos, ' 815 ')?.codigo, '815');
  assert.equal(produtoPeloCodigo(produtos, '999'), null);
  assert.equal(produtoPeloCodigo(produtos, ''), null);
  const clientes = [{ codigo: '900001', nome: 'CLIENTE TESTE' } as never];
  assert.equal(clientePeloCodigo(clientes, '900001')?.nome, 'CLIENTE TESTE');
});

test('venda salva volta ao formulário com quantidades completas', () => {
  const salva = {
    embarque: '2026-12-07',
    empresa: 'ITB',
    pedido_mae: '',
    vendedor: '',
    clientes: [
      { terceiro: '1', nome: '', loja: '', pedido_cliente: '' },
      { terceiro: '2', nome: '', loja: '', pedido_cliente: '' },
    ],
    itens: [{ codigo: '815', nome: 'X', preco: 1, unidade_cod: '1', unidade: 'kg', min: 1, max: 150, qtds: [5] }],
  };
  assert.deepEqual(paraFormulario(salva).itens[0].qtds, [5, 0]);
});

test('código digitado: aceita a sugestão da lista ou só o número', () => {
  assert.equal(codigoDigitado('815 - PRODUTO TESTE'), '815');
  assert.equal(codigoDigitado('  777777 '), '777777');
  assert.equal(codigoDigitado(''), '');
});
