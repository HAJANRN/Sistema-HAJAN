import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_PARCELAS, dataBr, diasEntre, diasValidos, listaDeNotas, montarChamado, somarDias, valorBr } from '../src/cargas/chamadoProrrogacao.ts';
import type { DadosChamado } from '../src/cargas/chamadoProrrogacao.ts';

const dados: DadosChamado = {
  apelido: 'LOJA EXEMPLO', cliente: 'LOJA EXEMPLO LTDA', codigo: '999111',
  notas: [
    { nota: '100001', parcelas: [
      { valor: 1234.56, vencimento: '2026-12-05' },
      { valor: 9000, vencimento: '2026-12-11' },
      { valor: 1234.5, vencimento: '2026-12-18' },
    ] },
    { nota: '100002', parcelas: [{ valor: 500, vencimento: '2026-12-05' }] },
  ],
  dias: 12, tipo: 'CHQ', numero: 42, unidade: 'AAA/BBB', assinatura: 'Fulano Exemplo', hora: 15,
};

test('somarDias cruza mês e ano', () => {
  assert.equal(somarDias('2026-12-18', 20), '2027-01-07');
  assert.equal(somarDias('2026-12-05', 12), '2026-12-17');
});

test('diasEntre calcula o prazo manual e rejeita vencimentos invertidos ou inválidos', () => {
  assert.equal(diasEntre('2026-12-05', '2027-01-15'), 41);
  assert.equal(diasEntre('2026-12-05', '2026-12-05'), 0);
  assert.equal(diasEntre('2026-12-05', '2026-12-04'), null);
  assert.equal(diasEntre('2026-02-31', '2026-03-01'), null);
});

test('datas e valores em formato brasileiro', () => {
  assert.equal(dataBr('2026-12-05'), '05/12/2026');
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
    '• (LOJA EXEMPLO LTDA – 999111) (Vide Anexo – Formulário Prorrogação)',
    '',
    '◦ NF JBS 100001 (Pedido CHQ nº 42 AAA/BBB)',
    cab,
    '1.234,56 | 05/12/2026 | 12 | 17/12/2026',
    '9.000,00 | 11/12/2026 | 12 | 23/12/2026',
    '1.234,50 | 18/12/2026 | 12 | 30/12/2026',
    '',
    '◦ NF JBS 100002 (Pedido CHQ nº 42 AAA/BBB)',
    cab,
    '500,00 | 05/12/2026 | 12 | 17/12/2026',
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
  assert.match(corpo, /\n• \(LOJA EXEMPLO LTDA\) \(Vide Anexo/);
  assert.match(montarChamado({ ...dados, hora: 20 }).corpo, /Boa noite! /);
});

test('dias zerados ou parcela sem vencimento deixam __', () => {
  const { corpo } = montarChamado({ ...dados, dias: 0, notas: [{ nota: '1', parcelas: [{ valor: 10, vencimento: '2026-12-05' }] }] });
  assert.match(corpo, /\n10,00 \| 05\/12\/2026 \| __ \| __\n/);
  const sem = montarChamado({ ...dados, notas: [{ nota: '1', parcelas: [{ valor: 10, vencimento: '' }] }] }).corpo;
  assert.match(sem, /\n10,00 \| __ \| 12 \| __\n/);
});

test('usa nova data editada no chamado quando informada', () => {
  const { corpo } = montarChamado({
    ...dados,
    notas: [{ nota: '1', parcelas: [{ valor: 10, vencimento: '2026-12-05', novaData: '2027-01-15', dias: 41 }] }],
  });
  assert.match(corpo, /\n10,00 \| 05\/12\/2026 \| 41 \| 15\/01\/2027\n/);
});

test('mais de MAX_PARCELAS parcelas numa nota é erro', () => {
  const parcelas = Array.from({ length: MAX_PARCELAS + 1 }, () => ({ valor: 1, vencimento: '2026-12-05' }));
  assert.throws(() => montarChamado({ ...dados, notas: [{ nota: '1', parcelas }] }), Error);
});

test('somarDias não lança: ano bissexto, valores absurdos e datas inválidas', () => {
  assert.equal(somarDias('2028-02-20', 10), '2028-03-01');
  assert.equal(somarDias('2026-12-31', 1), '2027-01-01');
  assert.equal(somarDias('2026-12-05', 99999999), '');
  assert.equal(somarDias('2026-12-05', 1.5).length, 10);
  assert.equal(somarDias('2026-12-05', Number.NaN), '');
  assert.equal(somarDias('2026-02-31', 1), '');
  assert.equal(somarDias('', 1), '');
});

test('dias absurdos deixam __ na nova data em vez de quebrar', () => {
  const { corpo } = montarChamado({ ...dados, dias: 99999999, notas: [{ nota: '1', parcelas: [{ valor: 10, vencimento: '2026-12-05' }] }] });
  assert.match(corpo, /\n10,00 \| 05\/12\/2026 \| 99999999 \| __\n/);
});

test('uma nota só usa "arquivo" no singular', () => {
  const { corpo } = montarChamado({ ...dados, notas: [dados.notas[0]] });
  assert.match(corpo, /\n01 arquivo c\/ Formulário Prorrogação\n/);
});

test('listaDeNotas tira - e ., descarta o que não é número e repetidos', () => {
  assert.deepEqual(listaDeNotas('100.001 / 100002, 100001; abc 12a4'), ['100001', '100002']);
  assert.deepEqual(listaDeNotas('  '), []);
});

test('diasValidos exige inteiro de 1 a 365', () => {
  for (const ok of [1, 17, 365]) assert.equal(diasValidos(ok), true);
  for (const ruim of [0, -3, 1.5, 366, 99999999, Number.NaN]) assert.equal(diasValidos(ruim), false);
});
