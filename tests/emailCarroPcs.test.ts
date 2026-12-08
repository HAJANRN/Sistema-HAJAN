import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linkGmail, montarEmailCarro } from '../src/emissor/emailCarro.ts';

const base = {
  numero: '2657',
  categorias: 'PÇS',
  arquivo: 'Pedido Hajan PÇS nº 2657 (Embarque RED 05.12.26).pdf',
  dataEmbarque: '2026-12-05',
  veiculo: 'Bi-truck',
  entregas: 21,
};

test('assunto segue o padrão usado com a Friboi', () => {
  const { assunto } = montarEmailCarro(base);
  assert.equal(assunto, 'Vendedor 1677169 - Pedido Hajan PÇS nº 2657 Embarque RED 05/12/26');
});

test('corpo traz o anexo, o veículo e a faixa de entregas', () => {
  const { corpo } = montarEmailCarro(base);
  assert.match(corpo, /^Prezados\(as\),/);
  assert.ok(corpo.includes('Pedido Hajan PÇS nº 2657 (Embarque RED 05.12.26).pdf'));
  assert.ok(corpo.includes('Veículo: Bitruck com 21 entregas'));
  assert.ok(corpo.includes('Embarque: RED - 05/12/26'));
  assert.ok(corpo.includes('1ª a 21ª entrega'));
  assert.ok(corpo.includes('Instrução de Embarque'));
  assert.ok(corpo.trimEnd().endsWith('Rep. Frigorífico Friboi (Grupo JBS)'));
});

test('carreta e uma entrega só', () => {
  const { corpo } = montarEmailCarro({ ...base, veiculo: 'Carreta', entregas: 1 });
  assert.ok(corpo.includes('Veículo: Carreta com 1 entrega'));
  assert.ok(corpo.includes('1ª entrega'));
  assert.ok(!corpo.includes('1ª a 1ª'));
});

test('sem sigla no nome do arquivo usa a unidade informada', () => {
  const { assunto } = montarEmailCarro({ ...base, arquivo: 'pedido.pdf', sigla: 'TCM' });
  assert.equal(assunto, 'Vendedor 1677169 - Pedido Hajan PÇS nº 2657 Embarque TCM 05/12/26');
});

test('link do Gmail leva Para e Cc separados por vírgula', () => {
  const url = new URL(linkGmail({ para: 'a@exemplo.com', cc: 'b@exemplo.com; c@exemplo.com', assunto: 'Assunto', corpo: 'Linha 1\nLinha 2' }));
  assert.equal(url.searchParams.get('to'), 'a@exemplo.com');
  assert.equal(url.searchParams.get('cc'), 'b@exemplo.com,c@exemplo.com');
  assert.equal(url.searchParams.get('su'), 'Assunto');
  assert.equal(url.searchParams.get('body'), 'Linha 1\nLinha 2');
});
