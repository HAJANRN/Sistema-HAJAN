import assert from 'node:assert/strict';
import { test } from 'node:test';
import { instrucoesPelasNotas } from '../server/faturamento/instrucaoDasNotas.js';

// Casamento de nomes simples para o teste: igual depois de tirar espaços e caixa.
const casar = (nomes: string[], pool: string[]) =>
  nomes.filter((n) => pool.some((p) => p.trim().toUpperCase() === n.trim().toUpperCase()));

const pedido = (id: string, numero: string, embarque: string, entrega: string) => ({
  id, number: numero, route: 'RN', ship_date: embarque, delivery_date: entrega,
});
const nota = (inst: string, emissao: string, cliente: string, placa: string | null = null) => ({
  inst_filial: inst, emissao, destinatario: cliente, placa_veiculo: placa,
});

test('liga o pedido à Inst. Filial cujas notas são todas de clientes do pedido, perto do embarque', () => {
  const pedidos = [pedido('p1', '100', '2026-12-05', '2026-12-07')];
  const nomes = new Map([['p1', ['CLIENTE A', 'CLIENTE B']]]);
  const notas = [
    nota('411774', '2026-12-05', 'CLIENTE A', 'AAA1B22'),
    nota('411774', '2026-12-05', 'CLIENTE B', 'AAA1B22'),
    nota('999999', '2026-12-05', 'OUTRO CLIENTE'),
  ];
  const r = instrucoesPelasNotas(pedidos, nomes, notas, casar);
  assert.deepEqual(r.get('p1'), { instrucao: '411.774', placas: 'AAA1B22' });
});

test('não liga quando a data está longe ou sobra cliente que não é do pedido', () => {
  const pedidos = [pedido('p1', '100', '2026-12-05', '2026-12-07')];
  const nomes = new Map([['p1', ['CLIENTE A']]]);
  const longe = [nota('411774', '2026-11-20', 'CLIENTE A')];
  const sobra = [nota('411775', '2026-12-05', 'CLIENTE A'), nota('411775', '2026-12-05', 'OUTRO')];
  assert.equal(instrucoesPelasNotas(pedidos, nomes, longe, casar).size, 0);
  assert.equal(instrucoesPelasNotas(pedidos, nomes, sobra, casar).size, 0);
});

test('empate entre dois pedidos diferentes fica sem vínculo', () => {
  const pedidos = [pedido('p1', '100', '2026-12-05', '2026-12-07'), pedido('p2', '200', '2026-12-05', '2026-12-07')];
  const nomes = new Map([['p1', ['CLIENTE A']], ['p2', ['CLIENTE A']]]);
  const notas = [nota('411774', '2026-12-05', 'CLIENTE A')];
  assert.equal(instrucoesPelasNotas(pedidos, nomes, notas, casar).size, 0);
});

test('revisões do mesmo pedido recebem a mesma instrução', () => {
  const pedidos = [pedido('p1-r0', '100', '2026-12-05', '2026-12-07'), pedido('p1-r1', '100', '2026-12-05', '2026-12-07')];
  const nomes = new Map([['p1-r0', ['CLIENTE A']], ['p1-r1', ['CLIENTE A']]]);
  const r = instrucoesPelasNotas(pedidos, nomes, [nota('411774', '2026-12-04', 'CLIENTE A')], casar);
  assert.equal(r.get('p1-r0')?.instrucao, '411.774');
  assert.equal(r.get('p1-r1')?.instrucao, '411.774');
});
