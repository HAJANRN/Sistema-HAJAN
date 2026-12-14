import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  agruparPorDia,
  contarPorTipo,
  filtrarPedidos,
  limitesDosPedidos,
  ordenarPedidos,
  type CampoOrdem,
  resumoClientes,
  rotuloDia,
  tipoDoPedido,
} from '../src/pedidos/emitidos.ts';

const pedido = (numero: string, tipo: string, entrega: string | null, clientes: string[] = [], cidades: string[] = []) => ({
  numero,
  tipo,
  unidade: 'R0 TST',
  entrega,
  clientes,
  paradas: clientes.map((cliente, i) => ({ destino: cliente, cliente, cidade: cidades[i] ?? null })),
});

test('tipo do pedido aceita PÇS com e sem cedilha e ignora categorias desconhecidas', () => {
  assert.equal(tipoDoPedido(' cxs '), 'CXS');
  assert.equal(tipoDoPedido('PÇS'), 'PCS');
  assert.equal(tipoDoPedido('pcs'), 'PCS');
  assert.equal(tipoDoPedido('CHQ'), 'CHQ');
  assert.equal(tipoDoPedido('SPG'), 'SPG');
  assert.equal(tipoDoPedido('OUTRO'), null);
});

test('contagem por tipo soma todos e cada tipo', () => {
  const lista = [pedido('1', 'CXS', '2026-12-04'), pedido('2', 'PÇS', '2026-12-04'), pedido('3', 'CXS', '2026-12-03')];
  assert.deepEqual(contarPorTipo(lista), { todos: 3, CXS: 2, PCS: 1, CHQ: 0, SPG: 0 });
});

test('filtro junta tipo e busca; a busca acha número, cliente e cidade, sem acento', () => {
  const lista = [
    pedido('3835', 'CXS', '2026-12-04', ['Mercado Ficticio A'], ['NATAL-RN']),
    pedido('3833', 'PÇS', '2026-12-01', ['Loja Ficticia B'], ['SÃO PAULO-SP']),
  ];
  assert.deepEqual(filtrarPedidos(lista, { termo: '', tipo: 'todos' }).map((p) => p.numero), ['3835', '3833']);
  assert.deepEqual(filtrarPedidos(lista, { termo: '', tipo: 'PCS' }).map((p) => p.numero), ['3833']);
  assert.deepEqual(filtrarPedidos(lista, { termo: '3835', tipo: 'todos' }).map((p) => p.numero), ['3835']);
  assert.deepEqual(filtrarPedidos(lista, { termo: 'ficticia b', tipo: 'todos' }).map((p) => p.numero), ['3833']);
  assert.deepEqual(filtrarPedidos(lista, { termo: 'sao paulo', tipo: 'todos' }).map((p) => p.numero), ['3833']);
  assert.deepEqual(filtrarPedidos(lista, { termo: 'natal', tipo: 'PCS' }), []);
});

test('pedido antigo sem paradas continua buscável pelos clientes', () => {
  const antigo = { numero: '10', tipo: 'CXS', unidade: 'R0 TST', entrega: '2026-12-01', clientes: ['Cliente Ficticio'] };
  assert.equal(filtrarPedidos([antigo], { termo: 'ficticio', tipo: 'todos' }).length, 1);
});

test('agrupa por dia de entrega mantendo a ordem recebida; sem data vai para um grupo próprio no fim', () => {
  const lista = [
    pedido('5', 'CXS', '2026-12-04'),
    pedido('4', 'CXS', '2026-12-04'),
    pedido('3', 'CXS', null),
    pedido('2', 'CXS', '2026-12-01'),
  ];
  const grupos = agruparPorDia(lista);
  assert.deepEqual(
    grupos.map((g) => [g.data, g.pedidos.map((p) => p.numero)]),
    [
      ['2026-12-04', ['5', '4']],
      ['2026-12-01', ['2']],
      [null, ['3']],
    ],
  );
  assert.deepEqual(agruparPorDia([]), []);
});

test('rótulo do dia mostra o dia da semana e a data curta', () => {
  assert.equal(rotuloDia('2026-12-04'), 'sex, 04/12');
  assert.equal(rotuloDia('2026-11-30'), 'seg, 30/11');
  assert.equal(rotuloDia(null), 'Sem data de entrega');
});

test('clientes resumidos: mostra os primeiros e conta o resto', () => {
  assert.deepEqual(resumoClientes([]), { visiveis: [], restantes: 0 });
  assert.deepEqual(resumoClientes(['A']), { visiveis: ['A'], restantes: 0 });
  assert.deepEqual(resumoClientes(['A', 'B', 'C', 'D']), { visiveis: ['A'], restantes: 3 });
  assert.deepEqual(resumoClientes(['A', 'B', 'C'], 2), { visiveis: ['A', 'B'], restantes: 1 });
});

test('ordena os pedidos por emissão, entrega, embarque ou número', () => {
  const p = (numero: string, criadoEm: string, entrega: string, embarque: string) => ({ numero, tipo: 'CXS', unidade: '', clientes: [], criadoEm, entrega, embarque });
  const lista = [p('10', '2026-12-01T12:00:00', '2026-12-09', '2026-12-05'), p('9', '2026-12-03T12:00:00', '2026-12-07', '2026-12-06'), p('11', '2026-12-02T12:00:00', '2026-12-08', '2026-12-04')];
  const numeros = (campo: CampoOrdem, desc: boolean) => ordenarPedidos(lista, { campo, desc }).map((x) => x.numero);
  assert.deepEqual(numeros('emissao', true), ['9', '11', '10']);
  // data de geração estragada num registro antigo não derruba a tela
  assert.equal(ordenarPedidos([...lista, p('8', '2026-13-99T99:99:99', '2026-12-01', '2026-12-01')], { campo: 'emissao', desc: true }).at(-1)?.numero, '8');
  assert.deepEqual(numeros('emissao', false), ['10', '11', '9']);
  assert.deepEqual(numeros('entrega', true), ['10', '11', '9']);
  assert.deepEqual(numeros('embarque', true), ['9', '10', '11']);
  assert.deepEqual(numeros('numero', false), ['9', '10', '11']);
  assert.deepEqual(agruparPorDia(ordenarPedidos(lista, { campo: 'emissao', desc: true }), 'emissao').map((g) => g.data), ['2026-12-03', '2026-12-02', '2026-12-01']);
});

test('o período do histórico inclui as entregas que ainda vão acontecer', () => {
  assert.deepEqual(limitesDosPedidos('30d', '2026-12-14'), { de: '2026-11-14', ate: '2027-03-14' });
  assert.deepEqual(limitesDosPedidos('mes', '2026-12-14'), { de: '2026-12-01', ate: '2026-12-31' });
  assert.deepEqual(limitesDosPedidos('ano', '2026-12-14'), { de: '2026-01-01', ate: '2027-03-14' });
  assert.deepEqual(limitesDosPedidos('ano', '2026-02-10'), { de: '2026-01-01', ate: '2026-12-31' });
});
