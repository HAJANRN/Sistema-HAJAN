import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { avisarNotasSemPedido } from '../server/avisoNotasSemPedido.js';

const HORA = 60 * 60_000;
const AGORA = Date.parse('2026-12-17T12:00:00Z');
const carga = (inst: string | null, extra: Record<string, unknown> = {}) => ({
  instFilial: inst,
  data: '2026-12-17',
  kg: 10,
  valor: 100,
  clientes: ['LOJA UM'],
  notas: [{ chave: `c${inst}`, numero: '123', atualizado_em: new Date(AGORA - 3 * HORA).toISOString() }],
  ...extra,
});

function cenario() {
  const db = new DatabaseSync(':memory:');
  const avisos: { titulo: string; mensagem: string; equipes: string[]; rota: string }[] = [];
  return { db, avisos, criar: (d: (typeof avisos)[number]) => avisos.push(d) };
}

test('na primeira vez só anota o que já estava sem pedido', () => {
  const { db, avisos, criar } = cenario();
  avisarNotasSemPedido(db, [carga('900001')], criar, AGORA);
  avisarNotasSemPedido(db, [carga('900001')], criar, AGORA);
  assert.equal(avisos.length, 0);
});

test('avisa uma vez quando aparece nota nova sem pedido', () => {
  const { db, avisos, criar } = cenario();
  avisarNotasSemPedido(db, [], criar, AGORA);
  avisarNotasSemPedido(db, [carga('900001')], criar, AGORA);
  avisarNotasSemPedido(db, [carga('900001')], criar, AGORA);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0].titulo, /900001/);
  assert.deepEqual(avisos[0].equipes, ['administracao', 'ti', 'logistica', 'vendas']);
});

test('espera a carência antes de avisar e depois avisa', () => {
  const { db, avisos, criar } = cenario();
  avisarNotasSemPedido(db, [], criar, AGORA);
  const recente = carga('900002', { notas: [{ chave: 'x', numero: '9', atualizado_em: new Date(AGORA - HORA / 2).toISOString() }] });
  avisarNotasSemPedido(db, [recente], criar, AGORA);
  assert.equal(avisos.length, 0);
  avisarNotasSemPedido(db, [recente], criar, AGORA + 2 * HORA);
  assert.equal(avisos.length, 1);
});

test('nota solta sem Inst. Filial avisa pelo número da nota', () => {
  const { db, avisos, criar } = cenario();
  avisarNotasSemPedido(db, [], criar, AGORA);
  avisarNotasSemPedido(db, [carga(null)], criar, AGORA);
  assert.match(avisos[0].titulo, /Nota 123 sem pedido/);
});
