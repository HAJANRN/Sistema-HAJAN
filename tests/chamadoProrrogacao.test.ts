import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_PARCELAS, dataBr, montarChamado, somarDias, valorBr } from '../src/cargas/chamadoProrrogacao.ts';
import type { DadosChamado } from '../src/cargas/chamadoProrrogacao.ts';

const dados: DadosChamado = {
  apelido: 'LOJA EXEMPLO', cliente: 'LOJA EXEMPLO LTDA', codigo: '999111',
  notas: [
    { nota: '100001', parcelas: [
      { valor: 1234.56, vencimento: '2026-12-04' },
      { valor: 9000, vencimento: '2026-12-11' },
      { valor: 1234.5, vencimento: '2026-12-18' },
    ] },
    { nota: '100002', parcelas: [{ valor: 500, vencimento: '2026-12-04' }] },
  ],
  dias: 17, tipo: 'CHQ', numero: 42, unidade: 'AAA/BBB', assinatura: 'Fulano Exemplo', hora: 15,
};

test('somarDias cruza mês e ano', () => {
  assert.equal(somarDias('2026-12-18', 17), '2027-01-04');
  assert.equal(somarDias('2026-12-04', 17), '2026-12-21');
});

test('datas e valores em formato brasileiro', () => {
  assert.equal(dataBr('2026-12-04'), '04/12/2026');
  assert.equal(valorBr(1234.56), '1.234,56');
  assert.equal(valorBr(500), '500,00');
  assert.equal(valorBr(1234567.5), '1.234.567,50');
});

test('monta o assunto e o corpo do chamado com duas notas', () => {
  const { assunto, corpo } = montarChamado(dados);
  assert.equal(assunto, 'Chamado Prorrogação NF JBS 100001 / 100002 (LOJA EXEMPLO – 999111)');
  const cab = 'Valor | Data Vencimento | dias a prorrogar | Nova Data Vencimento';
  assert.deepEqual(corpo.split('\n'), [
    'Prezados,',
    '',
    'Boa tarde! Favor abrir Chamado p/ solicitar Prorrogação por Atraso na Entrega conforme autorizado vide e-mail anexo:',
    '',
    'LOJA EXEMPLO LTDA (999111)',
    '',
    'NF JBS 100001 (Pedido CHQ nº 42 AAA/BBB)',
    cab,
    '1.234,56 | 04/12/2026 | 17 | 21/12/2026',
    '9.000,00 | 11/12/2026 | 17 | 28/12/2026',
    '1.234,50 | 18/12/2026 | 17 | 04/01/2027',
    '',
    'NF JBS 100002 (Pedido CHQ nº 42 AAA/BBB)',
    cab,
    '500,00 | 04/12/2026 | 17 | 21/12/2026',
    '',
    'Segue anexo:',
    '01 arquivo c/ NF JBS 100001',
    '01 arquivo c/ NF JBS 100002',
    '02 arquivos c/ Formulário Prorrogação',
    'Favor verificar, aguardamos retorno.',
    '',
    'Atenciosamente,',
    'Fulano Exemplo',
  ]);
});

test('saudação pela hora e sem código some o código e os parênteses', () => {
  const sem = { ...dados, codigo: '', hora: 9 };
  const { assunto, corpo } = montarChamado(sem);
  assert.equal(assunto, 'Chamado Prorrogação NF JBS 100001 / 100002 (LOJA EXEMPLO)');
  assert.match(corpo, /^Prezados,\n\nBom dia! Favor abrir/);
  assert.match(corpo, /\nLOJA EXEMPLO LTDA\n/);
  assert.match(montarChamado({ ...dados, hora: 20 }).corpo, /Boa noite! /);
});

test('dias zerados ou parcela sem vencimento deixam __', () => {
  const { corpo } = montarChamado({ ...dados, dias: 0, notas: [{ nota: '1', parcelas: [{ valor: 10, vencimento: '2026-12-04' }] }] });
  assert.match(corpo, /\n10,00 \| 04\/12\/2026 \| __ \| __\n/);
  const sem = montarChamado({ ...dados, notas: [{ nota: '1', parcelas: [{ valor: 10, vencimento: '' }] }] }).corpo;
  assert.match(sem, /\n10,00 \| __ \| 17 \| __\n/);
});

test('mais de MAX_PARCELAS parcelas numa nota é erro', () => {
  const parcelas = Array.from({ length: MAX_PARCELAS + 1 }, () => ({ valor: 1, vencimento: '2026-12-04' }));
  assert.throws(() => montarChamado({ ...dados, notas: [{ nota: '1', parcelas }] }), Error);
});
