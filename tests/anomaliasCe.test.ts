import assert from 'node:assert/strict';
import { test } from 'node:test';
import { montarCe, totaisItens } from '../src/anomalias/ce.ts';

const base = {
  ce: '10/26',
  nf: '5001',
  pedido: '77',
  planta: 'UNIDADE X',
  cliente: 'CLIENTE TESTE LTDA',
  placa: 'ABC1D23',
  motorista: 'MOTORISTA TESTE',
  transportadora: 'TRANSPORTES TESTE',
  rota: 'ROTA 1',
  valor_faturado: 1000,
  nf_devolucao: '900',
  data_devolucao: '2026-12-02',
  valor_devolucao: 20.5,
  datas: { aviso: '2026-12-01T12:00:00Z' },
  itens_ce: [
    { produto: 'PRODUTO A', faturado_kg: 100, quebra_kg: 1, preco: 10 },
    { produto: 'PRODUTO B', faturado_kg: 200, quebra_kg: 0.5, preco: 21 },
  ],
};

test('assunto segue o padrão da CE', () => {
  const { assunto } = montarCe(base, new Date('2026-12-07T15:00:00Z'));
  assert.equal(assunto, 'CE nº 10/26 - Irregularidade NF JBS 5001 (Pedido Hajan nº 77)');
});

test('corpo traz cabeçalho, embarque, devolução e itens com total', () => {
  const { corpo } = montarCe(base, new Date('2026-12-07T15:00:00Z'));
  assert.match(corpo, /CE nº 10\/26\s+Natal, 07 de dezembro de 2026/);
  assert.match(corpo, /Placa ABC1D23 – MOTORISTA TESTE \(TRANSPORTES TESTE\)/);
  assert.match(corpo, /NF Devolução 900 de 02\/12\/2026: R\$ 20,50/);
  assert.match(corpo, /PRODUTO A: faturado 100,000 kg, quebra 1,000 kg \(1,00%\) x R\$ 10,00 = R\$ 10,00/);
  assert.match(corpo, /TOTAL R\$ 20,50/);
  assert.match(corpo, /Favor verificar, aguardamos retorno\./);
});

test('totais somam quebra, faturado e valor', () => {
  assert.deepEqual(totaisItens(base.itens_ce), { faturado_kg: 300, quebra_kg: 1.5, valor: 20.5, percentual: 0.5 });
  assert.deepEqual(totaisItens([]), { faturado_kg: 0, quebra_kg: 0, valor: 0, percentual: 0 });
});

test('campos vazios não quebram o texto', () => {
  const { assunto, corpo } = montarCe({ nf: '1', cliente: 'X', datas: {} }, new Date('2026-12-07T15:00:00Z'));
  assert.equal(assunto, 'CE nº ___ - Irregularidade NF JBS 1 (Pedido Hajan nº ___)');
  assert.doesNotMatch(corpo, /undefined|null|NaN/);
});
