import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aceitou, conferenciaDe, filtrarFeitos, resumo } from '../src/abatimentos/conferencia.ts';
import type { Pedido } from '../src/abatimentos/tipos.ts';

const pedido = (id: number, mais: Partial<Pedido> = {}): Pedido => ({
  id, titulo: `T${id}`, nf: `10${id}`, vencimento: '2026-12-28', grupoNome: 'GRUPO UM', cliente: { nome: 'AÇOUGUE SÃO JOSÉ', codigo: '1' },
  aps: [], total: 1000 * id, saldoBase: 500000, situacao: 'pedido', criadoEm: `2026-12-1${id}T12:00:00Z`, por: 'ana', ...mais,
});
const semFiltro = { busca: '', de: '', ate: '' };
const ids = (lista: Pedido[]) => lista.map((p) => p.id);

test('classifica pela prova e pela situação', () => {
  const prova = { em: '2026-12-20T12:00:00Z', quitado: 1000 };

  assert.equal(conferenciaDe(pedido(1, { prova })), 'confirmado');
  assert.equal(conferenciaDe(pedido(1, { situacao: 'entrou' })), 'jbs');
  assert.equal(conferenciaDe(pedido(1, { situacao: 'conferir' })), 'conferir');
  assert.equal(conferenciaDe(pedido(1)), 'aguardando');
});

test('não lista cancelado e ordena do mais novo', () => {
  assert.deepEqual(ids(filtrarFeitos([pedido(1), pedido(3), pedido(2, { situacao: 'cancelado' })], semFiltro)), [3, 1]);
});

test('busca por cliente sem acento, por grupo e por nota', () => {
  const lista = [pedido(1), pedido(2, { cliente: { nome: 'MERCADO DOIS', codigo: '2' }, grupoNome: 'REDE DOIS' })];

  assert.deepEqual(ids(filtrarFeitos(lista, { ...semFiltro, busca: 'acougue sao' })), [1]);
  assert.deepEqual(ids(filtrarFeitos(lista, { ...semFiltro, busca: 'rede' })), [2]);
  assert.deepEqual(ids(filtrarFeitos(lista, { ...semFiltro, busca: '102' })), [2]);
});

test('pedido das 22h de Fortaleza fica no próprio dia', () => {
  const noite = pedido(1, { criadoEm: '2026-12-24T01:00:00Z' });

  assert.deepEqual(ids(filtrarFeitos([noite], { ...semFiltro, ate: '2026-12-23' })), [1]);
  assert.deepEqual(ids(filtrarFeitos([noite], { ...semFiltro, de: '2026-12-24' })), []);
});

test('soma por situação', () => {
  const r = resumo([pedido(1), pedido(2), pedido(3, { situacao: 'entrou' })]);

  assert.deepEqual(r.aguardando, { quantos: 2, total: 3000 });
  assert.deepEqual(r.jbs, { quantos: 1, total: 3000 });
  assert.deepEqual(r.confirmado, { quantos: 0, total: 0 });
});

test('a JBS aceitou só diz "sim" quando há a data da resposta', () => {
  assert.equal(aceitou(pedido(1, { aceitoEm: '2026-12-19T12:00:00Z' })), 'sim, 19/12');
  assert.equal(aceitou(pedido(1, { situacao: 'entrou', aMao: true })), 'marcado à mão');
  assert.equal(aceitou(pedido(1, { situacao: 'entrou' })), 'sem registro');
  assert.equal(aceitou(pedido(1, { situacao: 'entrou', prova: { em: '2026-12-20T12:00:00Z', quitado: 1 } })), 'sem registro');
  assert.equal(aceitou(pedido(1)), 'não');
});
