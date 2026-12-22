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

const completa = {
  ...base,
  ce_destinatario: 'Sr. Fulano',
  data_embarque: '2026-08-28',
  carga: 'Bitruck Peças c/ 12 entregas',
  motivo_devolucao: 'Divergência de pedido',
  racc: 'Comercial',
  entrega_desc: '4ª entrega: NF 5001 (CLIENTE TESTE LTDA, RUSSAS/CE)',
  ocorrido: 'O cliente não tinha espaço.',
};

test('corpo segue o modelo da equipe', () => {
  const { corpo } = montarCe(completa, new Date('2026-12-07T15:00:00Z'));
  for (const trecho of [
    'At. Sr. Fulano',
    'Embarque UNIDADE X 28/08/2026.',
    'Bitruck Peças c/ 12 entregas',
    'NF JBS 5001 de 28/08/2026: R$',
    'Motivo Devolução: Divergência de pedido',
    'RACC: Comercial',
    '4ª entrega: NF 5001 (CLIENTE TESTE LTDA, RUSSAS/CE)',
    'O cliente não tinha espaço.',
    'Segue:\nNF Devolução nº 900\nNF JBS nº 5001\nRegistro de Pesagem\n',
  ]) assert.ok(corpo.includes(trecho), trecho);
  assert.doesNotMatch(corpo, /Recibo/);
});

test('revenda entra no texto e traz o recibo nos anexos; anexos digitados valem', () => {
  const comRevenda = montarCe({ ...completa, revenda: 'Revenda para CLIENTE DOIS a R$ 18,00/kg.' }).corpo;
  assert.ok(comRevenda.includes('Revenda para CLIENTE DOIS a R$ 18,00/kg.'));
  assert.ok(comRevenda.includes('Registro de Pesagem\nRecibo da revenda\n'));
  assert.ok(montarCe({ ...completa, anexos: 'Só a foto' }).corpo.includes('Segue:\nSó a foto\n'));
});

test('embarque usa a praça de três letras quando a anomalia veio de uma entrega', () => {
  assert.match(montarCe({ ...completa, rota: 'TCM' }).corpo, /Embarque TCM 28\/08\/2026\./);
});
