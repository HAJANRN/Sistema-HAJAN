import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { etapasDaProrrogacao, resumoDasLinhas } from '../src/cargas/etapasProrrogacao.ts';
import { estadoDoSelo } from '../src/cargas/selosProrrogacao.ts';

const { prepararProrrogacoes, registrarProrrogacao, marcarRespondida, listarDoPedido } = await import('../server/faturamento/prorrogacoes.js' as string);
const { prepararSelos, listarSelos, marcarEtapa, concluirProrrogacao, linhasDoPedidoComMarcas } = await import('../server/faturamento/selosProrrogacao.js' as string);

const PEDIDO = { tipo: 'CHQ', numero: '900', rota: 'AAA' };
const selo = { type: 'CHQ', number: 900, route: 'AAA' };
const dia = (n: number) => new Date(Date.UTC(2026, 0, n, 12));
const banco = () => prepararSelos(prepararProrrogacoes(new DatabaseSync(':memory:')));
const email = (db: unknown, notas: string[], n: number) => registrarProrrogacao(db, { ...PEDIDO, etapa: 'pedido', notas }, dia(n));
const chamado = (db: unknown, notas: string[], n: number, linha?: number) => registrarProrrogacao(db, { ...PEDIDO, etapa: 'chamado', notas, linha }, dia(n));
const linhas = (db: unknown) => linhasDoPedidoComMarcas(db, PEDIDO, listarDoPedido(db, PEDIDO));
const estado = (db: unknown) => estadoDoSelo(listarSelos(db).itens, selo);

test('cada e-mail abre uma linha; o chamado entra na linha das suas notas', () => {
  const db = banco();
  const a = email(db, ['100', '101'], 1);
  const b = email(db, ['102'], 2);
  const c = chamado(db, ['101'], 3);
  assert.deepEqual(linhas(db).map((l: { id: number; notas: string[]; ids: number[] }) => [l.id, l.notas, l.ids]), [
    [a.id, ['100', '101'], [a.id, c.id]],
    [b.id, ['102'], [b.id]],
  ]);
});

test('a mesma nota pedida de novo vira outra linha, e o chamado vai para a linha escolhida', () => {
  const db = banco();
  const primeira = email(db, ['100'], 1);
  marcarRespondida(db, primeira.id, { origem: 'manual', em: dia(2) });
  const segunda = email(db, ['100'], 3);
  assert.notEqual(segunda.id, primeira.id);
  const c = chamado(db, ['100'], 4, primeira.id);
  assert.deepEqual(linhas(db).map((l: { ids: number[] }) => l.ids), [[primeira.id, c.id], [segunda.id]]);
});

test('copiar e depois abrir o Gmail no mesmo chamado não duplica', () => {
  const db = banco();
  const primeiro = chamado(db, ['500'], 1);
  assert.equal(chamado(db, ['500'], 2, primeiro.id).id, primeiro.id);
});

test('o resumo conta as prorrogações quando há mais de uma', () => {
  const etapa = (concluida: boolean) =>
    etapasDaProrrogacao([{ etapa: 'pedido', situacao: 'aguardando', criadaEm: '2026-01-01', respondidaEm: null }], concluida ? 'prorrogado' : null, 'CHQ');
  assert.equal(resumoDasLinhas([etapa(false), etapa(true)]), 'Prorrogações · 2, 1 concluída');
  assert.equal(resumoDasLinhas([etapa(true)]), 'Prorrogação concluída');
});

test('cancelada não vira linha; chamado sem e-mail tem a sua', () => {
  const db = banco();
  const c = chamado(db, ['500'], 1);
  assert.deepEqual(linhas(db).map((l: { id: number }) => l.id), [c.id]);
});

test('o pedido só fica prorrogado quando todas as linhas estão concluídas', () => {
  const db = banco();
  const a = email(db, ['100'], 1);
  const b = email(db, ['102'], 2);
  concluirProrrogacao(db, { ...PEDIDO, linha: a.id }, dia(3));
  assert.equal(estado(db), 'pendente');
  assert.deepEqual(linhas(db).map((l: { marca: { feitas: number } | null }) => l.marca?.feitas ?? null), [4, null]);
  concluirProrrogacao(db, { ...PEDIDO, linha: b.id }, dia(4));
  assert.equal(estado(db), 'prorrogado');
});

test('marcar uma etapa vale só para a linha marcada', () => {
  const db = banco();
  email(db, ['100'], 1);
  const b = email(db, ['102'], 2);
  marcarEtapa(db, { ...PEDIDO, linha: b.id, feitas: 2 }, 'Pessoa', dia(3));
  assert.deepEqual(linhas(db).map((l: { marca: { feitas: number } | null }) => l.marca?.feitas ?? null), [null, 2]);
});

test('marca antiga, do pedido todo, continua valendo para o que veio antes dela', () => {
  const db = banco();
  email(db, ['100'], 1);
  concluirProrrogacao(db, PEDIDO, dia(2));
  assert.equal(estado(db), 'prorrogado');
  email(db, ['102'], 3);
  assert.equal(estado(db), 'pendente');
  assert.deepEqual(linhas(db).map((l: { marca: { feitas: number } | null }) => l.marca?.feitas ?? null), [4, null]);
});

test('banco antigo ganha a coluna da linha sem perder registros', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE prorrogacoes_marcas (id INTEGER PRIMARY KEY, tipo TEXT NOT NULL, numero TEXT NOT NULL, rota TEXT NOT NULL, feitas INTEGER NOT NULL, por TEXT NOT NULL, em TEXT NOT NULL)');
  db.exec("INSERT INTO prorrogacoes_marcas (tipo, numero, rota, feitas, por, em) VALUES ('CHQ', '900', 'AAA', 4, '', '2026-01-02T00:00:00.000Z')");
  prepararSelos(prepararProrrogacoes(db));
  assert.equal(estado(db), 'prorrogado');
});

test('etapas marcadas à mão sem registro continuam quando o chamado é aberto', () => {
  const db = banco();
  marcarEtapa(db, { ...PEDIDO, feitas: 2 }, 'Pessoa', dia(1));
  chamado(db, ['500'], 2);
  assert.deepEqual(linhas(db).map((l: { marca: { feitas: number } | null }) => l.marca?.feitas ?? null), [2]);
});
