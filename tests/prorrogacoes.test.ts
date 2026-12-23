import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import {
  abertas,
  anotarLembrete,
  cancelarProrrogacao,
  devendoLembrete,
  listarDoPedido,
  marcarRespondida,
  prepararProrrogacoes,
  registrarProrrogacao,
} from '../server/faturamento/prorrogacoes.js';

const base = { tipo: 'CHQ', numero: '9001', rota: 'ROTA TESTE', cliente: 'Cliente Teste', etapa: 'pedido', notas: ['1001', '1002'], assunto: 'Prorrogação teste' };
const novoBanco = () => prepararProrrogacoes(new DatabaseSync(':memory:'));
const erroComStatus = (status: number) => (erro: { status?: number }) => erro.status === status;

test('registra e lista pelo pedido, mais nova primeiro', () => {
  const db = novoBanco();
  const primeira = registrarProrrogacao(db, base, new Date('2026-01-01T10:00:00Z'));
  const segunda = registrarProrrogacao(db, { ...base, etapa: 'chamado' }, new Date('2026-01-02T10:00:00Z'));
  registrarProrrogacao(db, { ...base, numero: '9002' });
  const itens = listarDoPedido(db, { tipo: 'CHQ', numero: '9001', rota: 'ROTA TESTE' });
  assert.deepEqual(itens.map((item) => item.id), [segunda.id, primeira.id]);
  assert.deepEqual(primeira.notas, ['1001', '1002']);
  assert.equal(primeira.situacao, 'aguardando');
  assert.equal(primeira.criadaEm, '2026-01-01T10:00:00.000Z');
});

test('só CHQ, SPG e CXS, etapa e notas válidas', () => {
  const db = novoBanco();
  assert.throws(() => registrarProrrogacao(db, { ...base, tipo: 'PCS' }), erroComStatus(400));
  assert.throws(() => registrarProrrogacao(db, { ...base, etapa: 'outra' }), erroComStatus(400));
  assert.throws(() => registrarProrrogacao(db, { ...base, notas: [] }), erroComStatus(400));
  assert.throws(() => registrarProrrogacao(db, { ...base, notas: ['12a4'] }), erroComStatus(400));
  assert.throws(() => registrarProrrogacao(db, { ...base, numero: '  ' }), erroComStatus(400));
  const limpa = registrarProrrogacao(db, { ...base, tipo: 'SPG', notas: [' 1.234-5 '] });
  assert.deepEqual(limpa.notas, ['12345']);
  assert.equal(registrarProrrogacao(db, { ...base, tipo: 'CXS' }).tipo, 'CXS');
});

test('marcar como respondida muda a situação uma vez e guarda origem e remetente', () => {
  const db = novoBanco();
  const { id } = registrarProrrogacao(db, base);
  const feita = marcarRespondida(db, id, { origem: 'email', remetente: 'fulano@exemplo.com', assuntoResposta: 'Re: teste', em: new Date('2026-02-01T00:00:00Z') });
  assert.equal(feita.situacao, 'respondida');
  assert.equal(feita.origemResposta, 'email');
  assert.equal(feita.remetente, 'fulano@exemplo.com');
  const outra = marcarRespondida(db, id, { origem: 'manual' });
  assert.equal(outra.origemResposta, 'email');
  assert.equal(outra.respondidaEm, feita.respondidaEm);
});

test('cancelar não reabre nem altera uma respondida', () => {
  const db = novoBanco();
  const { id } = registrarProrrogacao(db, base);
  marcarRespondida(db, id, { origem: 'manual' });
  assert.equal(cancelarProrrogacao(db, id).situacao, 'respondida');
  const outra = registrarProrrogacao(db, base);
  assert.equal(cancelarProrrogacao(db, outra.id).situacao, 'cancelada');
  assert.equal(marcarRespondida(db, outra.id, { origem: 'manual' }).situacao, 'cancelada');
});

test('id inexistente dá 404', () => {
  const db = novoBanco();
  assert.throws(() => marcarRespondida(db, 99, { origem: 'manual' }), erroComStatus(404));
  assert.throws(() => cancelarProrrogacao(db, 99), erroComStatus(404));
});

test('devendoLembrete só traz aguardando com 2 dias ou mais e sem aviso anotado', () => {
  const db = novoBanco();
  const velha = registrarProrrogacao(db, base, new Date('2026-03-01T10:00:00Z'));
  const nova = registrarProrrogacao(db, { ...base, numero: '9003' }, new Date('2026-03-02T12:00:00Z'));
  const respondida = registrarProrrogacao(db, { ...base, numero: '9004' }, new Date('2026-03-01T10:00:00Z'));
  marcarRespondida(db, respondida.id, { origem: 'manual' });
  const agora = new Date('2026-03-03T10:00:00Z');
  assert.deepEqual(devendoLembrete(db, agora).map((item) => item.id), [velha.id]);
  anotarLembrete(db, velha.id, agora);
  assert.deepEqual(devendoLembrete(db, agora), []);
  assert.deepEqual(devendoLembrete(db, new Date('2026-03-04T12:00:00Z')).map((item) => item.id), [nova.id]);
});

test('abertas não traz respondidas nem canceladas, mais antiga primeiro', () => {
  const db = novoBanco();
  const a = registrarProrrogacao(db, base, new Date('2026-04-01T00:00:00Z'));
  const b = registrarProrrogacao(db, { ...base, notas: ['2001'] }, new Date('2026-03-01T00:00:00Z'));
  const c = registrarProrrogacao(db, { ...base, notas: ['2002'] });
  const d = registrarProrrogacao(db, { ...base, notas: ['2003'] });
  marcarRespondida(db, c.id, { origem: 'manual' });
  cancelarProrrogacao(db, d.id);
  assert.deepEqual(abertas(db).map((item) => item.id), [b.id, a.id]);
});

test('registrar duas vezes o mesmo pedido aguardando devolve o mesmo registro', () => {
  const db = novoBanco();
  const primeira = registrarProrrogacao(db, base);
  const repetida = registrarProrrogacao(db, { ...base, notas: ['1002', '1001', '1001'] });
  assert.equal(repetida.id, primeira.id);
  assert.equal(listarDoPedido(db, { tipo: 'CHQ', numero: '9001', rota: 'ROTA TESTE' }).length, 1);
});

test('outra etapa, outras notas ou registro já respondido geram um novo', () => {
  const db = novoBanco();
  const primeira = registrarProrrogacao(db, base);
  assert.notEqual(registrarProrrogacao(db, { ...base, etapa: 'chamado' }).id, primeira.id);
  assert.notEqual(registrarProrrogacao(db, { ...base, notas: ['1001'] }).id, primeira.id);
  marcarRespondida(db, primeira.id, { origem: 'manual' });
  assert.notEqual(registrarProrrogacao(db, base).id, primeira.id);
});
