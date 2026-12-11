import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clientesDoPedido, juntarPlacas, montarEmailAtraso } from '../src/cargas/emailAtraso.ts';

const dados = {
  tipo: 'CXS', numero: 1234, unidade: 'AAA', embarque: '2026-11-20', placas: 'abc1d23, DEF-4567',
  cliente: 'CENTRAL EXEMPLO LTDA', apelido: 'EXEMPLO', codigo: '999111', notas: ['100001', '100002'],
  vencimento: '2026-12-18', responsavel: 'Fulano', hora: 15,
};

test('monta o assunto e o texto na ordem do modelo', () => {
  const { assunto, corpo } = montarEmailAtraso(dados);
  assert.equal(assunto, 'Atraso Entrega ABC-1D23 / DEF-4567 - NF JBS 100001 / 100002 (EXEMPLO – 999111)');
  assert.deepEqual(corpo.split('\n'), [
    'Boa tarde Fulano!',
    '',
    'Cliente reclamou atraso na entrega, favor enviar Quadro de Acompanhamento das Entregas c/ Data Prevista, Data Chegada e Data Saída e informar no corpo do e-mail quantidade de dias de atraso:',
    '',
    'CENTRAL EXEMPLO LTDA - (999111)',
    'Placa ABC-1D23 / DEF-4567 (Embarque AAA 20/11/2026 - Pedido Hajan CXS nº 1234)',
    'NF JBS nº 100001 / 100002 (Vcto: 18/12/2026);',
    '',
    'Favor verificar, aguardamos retorno',
  ]);
});

test('o que falta some do texto em vez de sair vazio', () => {
  const { assunto, corpo } = montarEmailAtraso({ ...dados, placas: '', codigo: '', vencimento: '', responsavel: ' ', hora: 9 });
  assert.equal(assunto, 'Atraso Entrega NF JBS 100001 / 100002 (EXEMPLO)');
  assert.match(corpo, /^Bom dia!\n/);
  assert.match(corpo, /\nCENTRAL EXEMPLO LTDA\nEmbarque AAA 20\/11\/2026 - Pedido Hajan CXS nº 1234\nNF JBS nº 100001 \/ 100002;\n/);
});

const nota = (number: string, client: string, extra = {}) => ({ number, client, clientCode: null, clientOfficial: null, city: null, kg: 1, value: 1, series: null, date: null, ...extra });

test('um cliente por vez, agrupando pelo cliente que está na nota', () => {
  const alfa = { clientCode: '999111', clientOfficial: 'CENTRAL DIST. ALFA' };
  const pedido = {
    deliveries: [{ seq: 1, name: 'OUTRA LOJA' }],
    billing: { invoices: [
      nota('2', 'CENTRAL DE DISTRIBUICAO ALFA LTDA', alfa),
      nota('1', 'CENTRAL DE DISTRIBUICAO ALFA LTDA', alfa),
      nota('3', 'CENTRAL DE DISTRIBUICAO ALFA LTDA', { ...alfa, kind: 'devolucao' }),
      nota('4', 'ATACADO BETA LTDA'),
    ] },
  };
  assert.deepEqual(clientesDoPedido(pedido as never), [
    { apelido: 'ALFA', cliente: 'CENTRAL DE DISTRIBUICAO ALFA LTDA', codigo: '999111', notas: ['1', '2'] },
    { apelido: 'ATACADO BETA', cliente: 'ATACADO BETA LTDA', codigo: '', notas: ['4'] },
  ]);
});

test('sem faturamento usa os clientes das entregas, uma vez cada, sem o ESC', () => {
  const entrega = (name: string, seq: number) => ({ seq, name });
  const pedido = { deliveries: [entrega('MERCADO GAMA #(N (Ag))#', 1), entrega('MERCADO GAMA', 2), entrega('ESC JBS', 3)] };
  assert.deepEqual(clientesDoPedido(pedido as never), [{ apelido: 'MERCADO GAMA', cliente: 'MERCADO GAMA', codigo: '', notas: [] }]);
});

test('junta as placas de todas as fontes, sem repetir e sem texto solto', () => {
  assert.equal(juntarPlacas('ABC1D23', 'abc-1d23, DEF4567 (carreta)', null), 'ABC-1D23 / DEF-4567');
  assert.equal(juntarPlacas(null, ''), '');
});

test('sem nota o assunto e o texto não ficam com campo vazio', () => {
  const { assunto, corpo } = montarEmailAtraso({ ...dados, notas: [], vencimento: '' });
  assert.equal(assunto, 'Atraso Entrega ABC-1D23 / DEF-4567 (EXEMPLO – 999111)');
  assert.doesNotMatch(corpo, /NF JBS/);
});
