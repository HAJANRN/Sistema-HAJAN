import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  faltaPedirDados,
  montarEmailDadosFaturamento,
  notasDeVenda,
  unidadeDoPedido,
  veiculoDoPedido,
} from '../src/cargas/dadosFaturamento.ts';
import { entrega, pedido } from './fixturasCargas.ts';

const nota = (number: string, extra: Record<string, unknown> = {}) => ({
  number,
  series: '1',
  date: '2026-12-20',
  client: 'LOJA UM',
  city: null,
  kg: 1,
  value: 1,
  ...extra,
});

const faturamento = (extra: Record<string, unknown> = {}) => ({
  status: 'Faturado',
  deliveryStatus: null,
  billedAt: '2026-12-20',
  shipAt: null,
  deliveryAt: null,
  kg: 1,
  value: 1,
  rows: 1,
  invoices: [nota('100'), nota('101')],
  erpOrders: [],
  clients: [],
  cities: [],
  plates: [],
  instruction: null,
  instructionCode: '111222',
  sourceFile: 'f.xlsx',
  updatedAt: '2026-12-20T10:00:00.000Z',
  ...extra,
});

const osso = pedido({ type: 'PCS', number: 77, route: 'AAA', shipDate: '2026-09-26', totalKg: 9000, billing: faturamento() });

test('conta só as notas de venda, sem repetir', () => {
  const invoices = [nota('100'), nota('100'), nota('101'), nota('102', { kind: 'devolucao' }), nota('103', { kind: 'revenda' })];
  assert.deepEqual(notasDeVenda({ ...osso, billing: faturamento({ invoices }) }).map((n) => n.number), ['100', '101']);
});

test('sem faturamento, as notas vêm do Drive', () => {
  const comDrive = { ...osso, billing: null, deliveries: [entrega({ notasDrive: [nota('300')] })] };
  assert.deepEqual(notasDeVenda(comDrive).map((n) => n.number), ['300']);
});

test('falta pedir só em carne com osso faturada a partir da estreia e ainda não pedida', () => {
  assert.equal(faltaPedirDados(osso), true);
  assert.equal(faltaPedirDados({ ...osso, type: 'CXS' }), false);
  assert.equal(faltaPedirDados({ ...osso, billing: null }), false);
  assert.equal(faltaPedirDados({ ...osso, dadosFaturamentoEm: '2026-12-20T12:00:00.000Z' }), false);
  const antigo = faturamento({ billedAt: '2026-12-15', invoices: [nota('100', { date: '2026-12-15' })] });
  assert.equal(faltaPedirDados({ ...osso, billing: antigo }), false);
});

test('veículo: o que a instrução diz vale mais que o peso', () => {
  assert.equal(veiculoDoPedido({ ...osso, branchInstruction: 'CARRETA 31/10 AAA HAJAN' }), 'Carreta');
  assert.equal(veiculoDoPedido({ ...osso, totalKg: 25000, billing: faturamento({ instruction: 'BITRUCK AAA' }) }), 'Bi-truck');
  assert.equal(veiculoDoPedido(osso), 'Bi-truck');
  assert.equal(veiculoDoPedido({ ...osso, totalKg: 25000 }), 'Carreta');
  assert.equal(veiculoDoPedido({ ...osso, totalKg: null }), '');
});

test('acha a unidade pela sigla ou pelo nome escrito na rota', () => {
  const unidades = [{ sigla: 'AAA', nome: 'CIDADE ÁGUA', emails: 'a@exemplo.com' }];
  assert.deepEqual(unidadeDoPedido(unidades, 'aaa'), { sigla: 'AAA', emails: 'a@exemplo.com', copia: '' });
  assert.deepEqual(unidadeDoPedido(unidades, 'Cidade Agua'), { sigla: 'AAA', emails: 'a@exemplo.com', copia: '' });
  assert.deepEqual(unidadeDoPedido(unidades, 'ZZZ'), { sigla: 'ZZZ', emails: '', copia: '' });
});

test('monta o e-mail no texto que a equipe usa', () => {
  const invoices = ['1', '2', '3', '4', '5', '6'].map((n) => nota(n));
  const { assunto, corpo } = montarEmailDadosFaturamento(
    { ...osso, billing: faturamento({ invoices }) },
    { sigla: 'AAA', veiculo: 'Bi-truck', hora: 9 },
  );
  assert.equal(assunto, 'Dados do Faturamento - Inst. 111.222 AAA - Pedido Hajan PÇS nº 77');
  assert.equal(
    corpo,
    [
      'Prezados,',
      '',
      'Bom dia ! Estamos precisando dos Dados do Faturamento (Diário de Faturamento, NFs, Romaneio da Instrução c/ Peso Peça por Peça, Controle de Estadia/Diário de Bordo e Termo de Responsabilidade), vocês conseguem nos ajudar?',
      '',
      'Inst. 111.222 AAA - Pedido Hajan PÇS nº 77',
      '',
      'Bi-truck Peças c/ 6 NFs Venda',
      '',
      'Embarque Previsto: 26/09/26 (Sáb.)',
      '',
      'Favor verificar, aguardamos retorno.',
    ].join('\n'),
  );
});

test('uma nota só fica no singular e o que falta não vira texto quebrado', () => {
  const semDados = { ...osso, shipDate: null, billing: faturamento({ instructionCode: null, invoices: [nota('1')] }) };
  const { corpo } = montarEmailDadosFaturamento(semDados, { sigla: 'AAA', veiculo: '', hora: 15 });
  assert.match(corpo, /^Prezados,\n\nBoa tarde !/);
  assert.match(corpo, /\n\nPedido Hajan PÇS nº 77 AAA\n\nPeças c\/ 1 NF Venda\n\n/);
  assert.doesNotMatch(corpo, /Inst\.|Embarque|null|undefined/);
});

test('pedido que o sistema não ligou às notas aceita instrução e quantidade digitadas', () => {
  const solto = { ...osso, billing: null };
  const { corpo, assunto } = montarEmailDadosFaturamento(solto, { sigla: 'AAA', veiculo: '', hora: 9, instrucao: '333444', nfs: 6 });
  assert.equal(assunto, 'Dados do Faturamento - Inst. 333.444 AAA - Pedido Hajan PÇS nº 77');
  assert.match(corpo, /Peças c\/ 6 NFs Venda/);
});

test('sem nota conhecida o e-mail não diz "0 NFs"', () => {
  const { corpo } = montarEmailDadosFaturamento({ ...osso, billing: null }, { sigla: 'AAA', veiculo: 'Carreta', hora: 9 });
  assert.match(corpo, /\n\nCarreta Peças\n\n/);
});
