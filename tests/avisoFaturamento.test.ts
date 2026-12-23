import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { avisarFaturados } from '../server/notificacoes/avisoFaturamento.js';
import { juntarAvisos, resumirNotificacao } from '../src/notificacoes/resumo.ts';
import { entrega, pedido } from './fixturasCargas.ts';

const nota = (number: string) => ({ number, series: '1', date: null, client: 'LOJA UM', city: null, kg: 1, value: 1 });
const semNota = pedido({ id: 'a', number: 10, route: 'AAA', deliveries: [entrega({ name: 'LOJA UM' })] });
const faturado = { ...semNota, deliveries: [entrega({ name: 'LOJA UM', notasDrive: [nota('100')] })] };

function cenario() {
  const db = new DatabaseSync(':memory:');
  const avisos: { titulo: string; mensagem: string; equipes: string[]; rota: string }[] = [];
  return { db, avisos, criar: (dados: (typeof avisos)[number]) => avisos.push(dados) };
}

test('na primeira vez só anota o que já estava faturado', () => {
  const { db, avisos, criar } = cenario();
  avisarFaturados(db, [faturado], criar);
  assert.equal(avisos.length, 0);
  avisarFaturados(db, [faturado], criar);
  assert.equal(avisos.length, 0);
});

test('avisa uma vez quando o pedido ganha nota de venda, mesmo trocando de revisão', () => {
  const { db, avisos, criar } = cenario();
  avisarFaturados(db, [semNota], criar);
  avisarFaturados(db, [faturado], criar);
  avisarFaturados(db, [{ ...faturado, id: 'a-r1', revision: 'R1' }], criar);
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].titulo, 'Pedido 10 (caixaria): faturado');
  assert.equal(avisos[0].mensagem, 'LOJA UM');
  assert.equal(avisos[0].rota, 'cargas');
  assert.deepEqual(avisos[0].equipes, ['logistica', 'vendas']);
});

test('o aviso de faturado não se mistura com o de agendar do mesmo pedido', () => {
  const aviso = { titulo: 'Pedido 10 (caixaria): faturado', mensagem: 'LOJA UM' };
  assert.deepEqual(resumirNotificacao(aviso), {
    titulo: 'Pedido faturado', detalhe: 'LOJA UM', pedido: { tipo: 'CXS', numero: 10 }, nomes: ['LOJA UM'],
  });
  const base = { mensagem: 'LOJA UM', lida: false };
  assert.equal(juntarAvisos([{ ...base, id: 2, titulo: aviso.titulo }, { ...base, id: 1, titulo: 'Pedido 10 (caixaria): agendar LOJA UM' }]).length, 2);
});

test('se gravar o aviso falhar, o pedido não fica marcado como avisado', () => {
  const { db, avisos, criar } = cenario();
  avisarFaturados(db, [semNota], criar);
  assert.throws(() => avisarFaturados(db, [faturado], () => { throw new Error('banco ocupado'); }), /ocupado/);
  avisarFaturados(db, [faturado], criar);
  assert.equal(avisos.length, 1);
});

test('o mesmo número em duas rotas aparece em dois avisos de faturado', () => {
  const titulo = 'Pedido 10 (caixaria): faturado';
  assert.equal(juntarAvisos([{ id: 2, titulo, mensagem: 'LOJA DOIS', lida: false }, { id: 1, titulo, mensagem: 'LOJA UM', lida: false }]).length, 2);
});
