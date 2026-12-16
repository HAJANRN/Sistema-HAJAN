import assert from 'node:assert/strict';
import { test } from 'node:test';
import { etapasDaProrrogacao, resumoDasEtapas } from '../src/cargas/etapasProrrogacao.ts';

const reg = (etapa: 'pedido' | 'chamado', situacao: 'aguardando' | 'respondida' | 'cancelada', criadaEm = '2026-12-10T10:00:00Z', respondidaEm: string | null = null) =>
  ({ id: 1, etapa, situacao, criadaEm, respondidaEm });
const estados = (...a: Parameters<typeof etapasDaProrrogacao>) => etapasDaProrrogacao(...a).map((e) => e.estado);

test('sem nada, a primeira etapa é a atual', () => {
  assert.deepEqual(estados([], null, 'CXS'), ['atual', 'futura', 'futura', 'futura']);
  assert.equal(resumoDasEtapas(etapasDaProrrogacao([], null, 'CXS')), 'Prorrogação · não iniciada');
});

test('cada registro marca a sua etapa e a seguinte vira a atual', () => {
  assert.deepEqual(estados([reg('pedido', 'aguardando')], 'pendente', 'CXS'), ['feita', 'atual', 'futura', 'futura']);
  const respondido = [reg('pedido', 'respondida', undefined, '2026-12-11T10:00:00Z')];
  assert.deepEqual(estados(respondido, 'pendente', 'CXS'), ['feita', 'feita', 'atual', 'futura']);
  assert.equal(resumoDasEtapas(etapasDaProrrogacao(respondido, 'pendente', 'CXS')), 'Prorrogação · 2 de 4 · próximo: chamado aberto');
  assert.deepEqual(estados([...respondido, reg('chamado', 'aguardando')], 'pendente', 'CXS'), ['feita', 'feita', 'feita', 'atual']);
});

test('concluída sem registros: só o último check, o resto sem registro', () => {
  const etapas = etapasDaProrrogacao([], 'prorrogado', 'CXS');
  assert.deepEqual(etapas.map((e) => e.estado), ['sem-registro', 'sem-registro', 'sem-registro', 'feita']);
  assert.equal(resumoDasEtapas(etapas), 'Prorrogação concluída');
});

test('pendente antiga sem registros: o que falta é concluir', () => {
  assert.deepEqual(estados([], 'pendente', 'CXS'), ['sem-registro', 'sem-registro', 'sem-registro', 'atual']);
});

test('registro cancelado não conta; data é a do mais novo', () => {
  assert.deepEqual(estados([reg('pedido', 'cancelada')], null, 'CXS'), ['atual', 'futura', 'futura', 'futura']);
  const dois = [reg('pedido', 'aguardando', '2026-12-01T10:00:00Z'), reg('pedido', 'aguardando', '2026-12-09T10:00:00Z')];
  assert.equal(etapasDaProrrogacao(dois, 'pendente', 'CXS')[0].quando, '2026-12-09T10:00:00Z');
});

test('o nome da primeira etapa muda no charque', () => {
  assert.equal(etapasDaProrrogacao([], null, 'CHQ')[0].titulo, 'E-mail de prorrogação');
  assert.equal(etapasDaProrrogacao([], null, 'SPG')[0].titulo, 'E-mail de atraso');
});
