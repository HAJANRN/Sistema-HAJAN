import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sugerir } from '../src/abatimentos/regras.ts';
import { estadoPlanilhas, organizar } from '../src/abatimentos/situacao.ts';
import type { Ap, Grupo, Titulo } from '../src/abatimentos/tipos.ts';

const ap = (titulo: string, saldo: number, extra: Partial<Ap> = {}): Ap => ({ titulo, loja: '500', lojaNome: 'LOJA 500', grupo: '900', saldo, assinada: true, nf: '999', nfd: '11111', ocorrencia: '1', lancamento: '2026-12-01', livre: true, ...extra });
const boleto = (saldo: number, extra: Partial<Titulo> = {}): Titulo => ({ titulo: 'X-001', loja: '500', lojaNome: 'LOJA 500', grupo: '900', nf: '1', vencimento: '2026-12-22', saldo, cnpj: '', livre: true, ...extra });
const grupo = (nome: string, aps: Ap[], titulos: Titulo[]): Grupo => ({
  grupo: nome, nome, aps, titulos,
  disponivel: aps.filter((a) => a.livre && a.assinada).reduce((s, a) => s + a.saldo, 0),
  semAssinatura: aps.filter((a) => a.livre && !a.assinada).reduce((s, a) => s + a.saldo, 0),
});

test('quando não cabe tudo num boleto, sugere os créditos que cabem', () => {
  const s = sugerir(grupo('A', [ap('P', 10000), ap('G', 20000)], [boleto(25000)]));
  assert.deepEqual([s.aps, s.titulo], [['G'], 'X-001']);
  assert.match(s.motivo, /cabem/);
});

test('separa o que dá para pedir do que não dá, com o motivo em palavras simples', () => {
  const { paraPedir, aindaNao } = organizar([
    grupo('PODE', [ap('A', 10000)], [boleto(50000)]),
    grupo('SEM ASSINATURA', [ap('B', 700, { assinada: false })], [boleto(50000)]),
    grupo('SEM BOLETO', [ap('C', 800)], []),
    grupo('OCUPADO', [ap('D', 900)], [boleto(50000, { livre: false })]),
    grupo('GRANDE', [ap('E', 90000)], [boleto(50000)]),
    grupo('JA PEDIDO', [ap('F', 100, { livre: false })], [boleto(50000)]),
    grupo('ZERADO', [ap('Z', 0)], [boleto(50000)]),
  ]);
  assert.deepEqual(paraPedir.map((p) => [p.grupo.nome, p.total, p.titulo.titulo]), [['PODE', 10000, 'X-001']]);
  assert.deepEqual(aindaNao.map((n) => [n.grupo.nome, n.valor]), [['GRANDE', 90000], ['OCUPADO', 900], ['SEM BOLETO', 800], ['SEM ASSINATURA', 700]]);
  const motivos = aindaNao.map((n) => n.motivo).join('|');
  for (const trecho of [/maior que/, /já tem um pedido/, /Não tem boleto/, /Falta assinar/]) assert.match(motivos, trecho);
});

test('diz de quando são as planilhas e avisa quando estão velhas ou faltando', () => {
  const agora = new Date(2026, 11, 16, 10);
  const em = (dia: number) => new Date(2026, 11, dia, 8).toISOString();
  const todas = (dia: number) => ({ ap: em(dia), titulos: em(dia), ra: em(16) });
  assert.deepEqual(estadoPlanilhas(todas(16), agora), { nivel: 'ok', texto: 'Planilhas atualizadas hoje.' });
  assert.equal(estadoPlanilhas(todas(15), agora).texto, 'Planilhas atualizadas ontem.');
  assert.deepEqual(estadoPlanilhas(todas(10), agora).nivel, 'velha');
  assert.match(estadoPlanilhas(todas(10), agora).texto, /10\/12/);
  assert.equal(estadoPlanilhas({ ap: null, titulos: em(16), ra: null }, agora).nivel, 'falta');
});
