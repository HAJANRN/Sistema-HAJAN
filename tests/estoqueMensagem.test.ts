import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  escaparWhatsApp,
  montarMensagem,
  normalizarPreco,
  podarSelecao,
  type ItemMensagem,
} from '../src/vendas/mensagem.ts';

const item = (codigo: string, descricao: string, unidades: string[], preco = '', quantidades: Record<string, number> = {}): ItemMensagem => ({
  codigo,
  descricao,
  unidades,
  quantidades,
  preco,
});

test('monta o cabeçalho, produtos, unidades e preço no formato combinado', () => {
  const texto = montarMensagem(
    [item('1', 'COSTELA DO TRASEIRO BOV CONG', ['AFT', 'CPG'], '24,90'), item('2', 'RABO BOV CONG', ['AFT'], '31,5')],
    '2026-12-10',
    { comQuantidade: false },
  );
  assert.equal(
    texto,
    '*Disponível para você — 10/12*\n\n*COSTELA DO TRASEIRO BOV CONG*\n• AFT · CPG\n• R$ 24,90/kg\n\n*RABO BOV CONG*\n• AFT\n• R$ 31,50/kg',
  );
});

test('com quantidade: uma unidade por linha com os kg, só das unidades marcadas', () => {
  const texto = montarMensagem(
    [item('1', 'RABO BOV CONG', ['AFT', 'CPG'], '31', { AFT: 1200.4, CPG: 800, DMT: 50 }), item('2', 'FÍGADO', ['AFT'], '', { AFT: 9.6 })],
    '2026-12-10',
  );
  assert.equal(
    texto,
    [
      '*Disponível para você — 10/12*',
      '',
      '*RABO BOV CONG*',
      '• AFT — 1.200 kg',
      '• CPG — 800 kg',
      '• R$ 31,00/kg',
      '',
      '*FÍGADO*',
      '• AFT — 10 kg',
    ].join('\n'),
  );
});

test('com quantidade ligada por padrão; unidade sem quantidade conhecida sai só com o nome', () => {
  const texto = montarMensagem([item('1', 'RABO', ['AFT', 'CPG'], '', { AFT: 5 })], '2026-12-10');
  assert.ok(texto.includes('• AFT — 5 kg\n• CPG'));
  assert.ok(!texto.includes('CPG —'));
});

test('preço em branco ou inválido omite a linha de preço', () => {
  const texto = montarMensagem([item('1', 'RABO', ['AFT'], ''), item('2', 'FÍGADO', ['CPG'], 'abc')], '2026-12-10');
  assert.ok(!texto.includes('R$'));
  assert.ok(texto.includes('*RABO*\n• AFT\n\n*FÍGADO*\n• CPG'));
});

test('normalizarPreco: vírgula, ponto, milhar; inválidos viram null', () => {
  assert.equal(normalizarPreco('24,9'), 24.9);
  assert.equal(normalizarPreco('24.9'), 24.9);
  assert.equal(normalizarPreco('1.234,50'), 1234.5);
  assert.equal(normalizarPreco(' 31 '), 31);
  for (const ruim of ['abc', '0', '-3', '', '  ', '1,2,3']) assert.equal(normalizarPreco(ruim), null, ruim);
});

test('nome com asterisco ou sublinhado não quebra o negrito', () => {
  assert.equal(escaparWhatsApp('CARNE *ESPECIAL* _X_'), 'CARNE ESPECIAL X');
  const texto = montarMensagem([item('1', 'A*B_C', ['AFT'], '10')], '2026-12-10');
  assert.ok(texto.includes('*ABC*'));
});

test('produto sem unidades fica fora e sem itens devolve texto vazio', () => {
  assert.equal(montarMensagem([], '2026-12-10'), '');
  assert.equal(montarMensagem([item('1', 'RABO', [], '10')], '2026-12-10'), '');
  const texto = montarMensagem([item('1', 'RABO', [], '10'), item('2', 'FÍGADO', ['AFT'], '9')], '2026-12-10');
  assert.ok(!texto.includes('RABO'));
});

test('podarSelecao tira unidades sem estoque e produtos sem unidades', () => {
  const produtos = [
    { codigo: '1', descricao: 'RABO', unidades: ['AFT'], quantidades: { AFT: 40 }, preco: 31, regua: 30 },
    { codigo: '3', descricao: 'LÍNGUA', unidades: ['CPG', 'DMT'], quantidades: { CPG: 1, DMT: 2 }, preco: null, regua: null },
  ];
  const itens = [
    item('1', 'RABO', ['AFT', 'CPG'], '31'),
    item('2', 'SUMIU', ['AFT'], '5'),
    item('3', 'LÍNGUA', ['GYN'], ''),
  ];
  assert.deepEqual(podarSelecao(itens, produtos), [item('1', 'RABO', ['AFT'], '31', { AFT: 40 })]);
});
