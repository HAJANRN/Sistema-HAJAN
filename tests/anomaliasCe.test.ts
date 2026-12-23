import assert from 'node:assert/strict';
import { test } from 'node:test';
import { devolucaoDigitada, montarCe, totaisItens } from '../src/anomalias/ce.ts';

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

test('corpo segue o modelo da equipe: o motivo é o tipo e não há entrega, ocorrido nem revenda', () => {
  const { corpo } = montarCe({ ...completa, tipo: 'quebra_peso', revenda: 'Revenda para CLIENTE DOIS.' }, new Date('2026-12-07T15:00:00Z'));
  for (const trecho of [
    'At. Sr. Fulano',
    'Embarque UNIDADE X 28/08/2026.',
    'NF JBS 5001 de 28/08/2026: R$',
    'Motivo Devolução: Quebra de peso',
    'RACC: Comercial',
    'Segue:\nNF Devolução nº 900\nNF JBS nº 5001\nRegistro de Pesagem\n',
  ]) assert.ok(corpo.includes(trecho), trecho);
  assert.doesNotMatch(corpo, /Divergência de pedido|12 entregas|4ª entrega|O cliente não tinha|Revenda|Recibo/);
});

test('anexos digitados valem', () => {
  assert.ok(montarCe({ ...completa, anexos: 'Só a foto' }).corpo.includes('Segue:\nSó a foto\n'));
});

test('embarque sai com a planta, e os arquivos entram na lista de anexos', () => {
  const { corpo } = montarCe({ ...completa, planta: 'RED', arquivos: ['Pesagem.pdf'] });
  assert.match(corpo, /Embarque RED 28\/08\/2026\./);
  assert.ok(corpo.includes('Registro de Pesagem\nPesagem.pdf\n'));
});

test('tirar um produto desconta o valor dele na nota; sem o valor, o faturado não muda', async () => {
  const { tirarDoValor } = await import('../src/anomalias/formulario.ts');
  const a = { produto: '355856 Dianteiro', faturado_kg: '385,8', quebra_kg: '', preco: '' };
  const b = { produto: '371842 P. Agulha', faturado_kg: '145,975', quebra_kg: '', preco: '' };
  const valores = { '355856': 9259.2, '371842': 2533.7 };
  assert.equal(tirarDoValor('11792,9', [a, b], [a], valores), '9.259,20');
  assert.equal(tirarDoValor('11792,9', [a, b], [], valores), '0,00');
  assert.equal(tirarDoValor('11792,9', [a, b], [a], {}), '11792,9');
  assert.equal(tirarDoValor('11792,9', [a], [a, b], valores), '11792,9'); // adicionar não mexe
});

test('valor de devolução igual à soma da quebra é automático; diferente foi digitado', () => {
  assert.equal(devolucaoDigitada(20.5, base.itens_ce), null);
  assert.equal(devolucaoDigitada(null, base.itens_ce), null);
  assert.equal(devolucaoDigitada(undefined, []), null);
  assert.equal(devolucaoDigitada(35, base.itens_ce), 35);
  assert.equal(devolucaoDigitada(35, []), 35);
});
