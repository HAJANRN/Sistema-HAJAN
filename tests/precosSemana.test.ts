import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as XLSX from 'xlsx';

const { lerTabelaPrecos } = await import('../server/vendas/precosSemana.js' as string);

const HOJE = new Date('2026-12-09T12:00:00Z');
const CABECALHO = ['PRODUTO CÓDIGO', 'PRODUTO', 'LINHA', 'PREÇO COMERCIAL', 'PREÇO RÉGUA', 'VAR SEM ANT'];

function tabela(linhas: unknown[][], aba = 'NE'): Buffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linhas), aba);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

const normal = () =>
  tabela([
    ['TABELA DE PREÇOS - ATACADO RN/PB'],
    ['Vigencia: 03 a 07/11'],
    CABECALHO,
    [121, 'RABO BOV CONG (121)', 'FRIBOI', 31, 30, 0],
    [370918, 'COSTELA DO TRASEIRO BOV CONG', 'DO CHEF', '29,5', 29, 0],
    ['sem código', 'LINHA SOLTA', null, 1, 1, 0],
    [999, 'SEM RÉGUA', 'FRIBOI', 10, null, 0],
  ]);

const status = (arquivo: Buffer) => {
  try {
    lerTabelaPrecos(arquivo, HOJE);
  } catch (erro) {
    return (erro as { status?: number }).status;
  }
  return undefined;
};

test('lê vigência, códigos e preços da aba NE', () => {
  const r = lerTabelaPrecos(normal(), HOJE);
  assert.equal(r.vigencia, 'Vigencia: 03 a 07/11');
  assert.deepEqual(r.itens[0], { codigo: '121', comercial: 31, regua: 30 });
  assert.deepEqual(r.itens[1], { codigo: '370918', comercial: 29.5, regua: 29 });
});

test('ignora linha sem código numérico e aceita régua vazia', () => {
  const r = lerTabelaPrecos(normal(), HOJE);
  assert.equal(r.itens.length, 3);
  assert.deepEqual(r.itens[2], { codigo: '999', comercial: 10, regua: null });
});

test('deduz validaAte da vigência usando o ano mais próximo de hoje', () => {
  assert.equal(lerTabelaPrecos(normal(), HOJE).validaAte, '2026-11-07');
  assert.equal(lerTabelaPrecos(normal(), new Date('2027-01-05T12:00:00Z')).validaAte, '2026-11-07');
});

test('vigência ilegível deixa validaAte nulo', () => {
  const r = lerTabelaPrecos(tabela([['x'], ['Vigência: em breve'], CABECALHO, [1, 'A', 'F', 5, 4, 0]]), HOJE);
  assert.equal(r.validaAte, null);
});

test('recusa arquivo sem a aba NE', () => {
  assert.equal(status(tabela([CABECALHO, [1, 'A', 'F', 5, 4, 0]], 'OUTRA')), 400);
});

test('recusa sem linha de títulos, sem produtos ou que não é planilha', () => {
  assert.equal(status(tabela([['nada'], [1, 2, 3]])), 400);
  assert.equal(status(tabela([['Vigencia: 03 a 07/11'], CABECALHO])), 400);
  assert.equal(status(Buffer.from('lixo')), 400);
  assert.equal(status(Buffer.alloc(0)), 400);
});
