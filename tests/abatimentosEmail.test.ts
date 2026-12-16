import assert from 'node:assert/strict';
import { test } from 'node:test';
import { htmlDoEmail, montarEmail } from '../src/abatimentos/email.ts';
import { sugerir } from '../src/abatimentos/regras.ts';
import type { Ap, Grupo, Titulo } from '../src/abatimentos/tipos.ts';

const ap = (titulo: string, saldo: number, nf = '999'): Ap => ({ titulo, loja: '500', lojaNome: 'LOJA 500', grupo: '900', saldo, assinada: true, nf, nfd: '11111', ocorrencia: '1', lancamento: '2026-12-01', livre: true });
const boleto = (titulo: string, vencimento: string, saldo: number, nf = '1'): Titulo => ({ titulo, loja: '500', lojaNome: 'LOJA 500', grupo: '900', nf, vencimento, saldo, cnpj: '', livre: true });
const grupo = (titulos: Titulo[], aps = [ap('A', 10000), ap('B', 20000)]): Grupo => ({ grupo: '900', nome: 'GRUPO 900', aps, titulos, disponivel: 30000, semAssinatura: 0 });

test('sugere o boleto que vence primeiro e comporta o total', () => {
  const s = sugerir(grupo([boleto('X-001', '2026-12-18', 100), boleto('Y-001', '2026-12-22', 500000)]));
  assert.deepEqual([s.titulo, s.aps], ['Y-001', ['A', 'B']]);
});

test('prefere a mesma nota da AP, na 3ª parcela', () => {
  const titulos = [boleto('Y-001', '2026-12-18', 500000), boleto('N-002', '2026-12-28', 500000, '999'), boleto('N-003', '2027-01-07', 500000, '999')];
  const s = sugerir(grupo(titulos));
  assert.equal(s.titulo, 'N-003');
  assert.match(s.motivo, /mesma nota/);
});

test('sem a 3ª parcela, usa outra parcela a vencer da mesma nota', () => {
  const s = sugerir(grupo([boleto('Y-001', '2026-12-18', 500000), boleto('N-002', '2026-12-28', 500000, '999'), boleto('N-003', '2027-01-07', 100, '999')]));
  assert.equal(s.titulo, 'N-002');
});

test('sem boleto que comporte, não sugere e diz o motivo', () => {
  const s = sugerir(grupo([boleto('X-001', '2026-12-18', 100)]));
  assert.equal(s.titulo, null);
  assert.match(s.motivo, /300,00/);
  assert.equal(sugerir(grupo([], [{ ...ap('A', 1), assinada: false }])).aps.length, 0);
});

const dados = { cliente: { nome: 'CLIENTE FICTICIO', cnpj: '00000000000100' }, nf: '123', vencimento: '2026-12-16', saldo: 900000, abatimento: 250000, solicitadoEm: '2026-12-07', hora: 8, assinatura: 'Pessoa de Teste' };

test('o e-mail faz a conta', () => {
  const { assunto, corpo } = montarEmail(dados);
  assert.equal(assunto, 'Abatimento NF JBS 123 Vcto 16/12/2026 (CLIENTE FICTICIO – Solicitação 07/12/2026)');
  for (const trecho of ['Bom dia! Favor conceder', '• CLIENTE FICTICIO - 00.000.000/0001-00', 'R$ 9.000,00', 'R$ 2.500,00 -', 'R$ 6.500,00', 'Pessoa de Teste']) assert.ok(corpo.includes(trecho), trecho);
  assert.match(montarEmail({ ...dados, hora: 14 }).corpo, /Boa tarde/);
});

test('sem CNPJ não sobra o traço; nome de cliente não vira tag', () => {
  assert.ok(montarEmail({ ...dados, cliente: { nome: 'X', cnpj: '' } }).corpo.includes('• X\n'));
  const html = htmlDoEmail({ ...dados, cliente: { nome: '<img src=x>', cnpj: '' }, assinatura: '<b>' });
  assert.ok(!html.includes('<img') && !html.includes('<b>'));
  assert.ok(!html.includes('border:1px'));
});
