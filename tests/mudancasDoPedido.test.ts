import assert from 'node:assert/strict';
import { test } from 'node:test';

const { emitidoDoPayload, mudancasDoPedido } = await import('../server/emissor/emissorJbsMontagem.js' as string);

const entrega = (over: Record<string, unknown> = {}) => ({
  pedido_jbs: '1',
  inst_filial: '500001',
  placa: 'AAA-1A11',
  motorista: 'João da Silva',
  transportadora: 'Alfa Cargas',
  ...over,
});
const pedido = (numero: string, entregas: unknown[]) =>
  emitidoDoPayload(numero, { unidade: 'RED - REDENÇÃO', data_embarque: '14/12/2026', data_entrega: '17/12/2026', entregas });
const fonte = (over: Record<string, unknown> = {}) => ({
  instFilial: '500001',
  unidade: 'RED',
  pedidosJbs: ['1', '2'],
  placas: ['AAA1A11'],
  motoristas: ['JOÃO DA SILVA'],
  transportadoras: ['ALFA CARGAS'],
  embarque: '14/12/2026',
  entrega: '17/12/2026',
  ...over,
});
const feito = pedido('3878', [entrega(), entrega({ pedido_jbs: '2' })]);

test('sem mudança nenhuma não avisa', () => {
  assert.deepEqual(mudancasDoPedido(fonte(), [feito]), []);
});

test('uma das duas placas da carreta trocou: avisa o carro', () => {
  const carreta = pedido('3878', [entrega({ placa: 'AAA-1A11 BBB-2B22' }), entrega({ pedido_jbs: '2' })]);
  const [aviso] = mudancasDoPedido(fonte({ placas: ['AAA1A11', 'CCC3C33'] }), [carreta]);
  assert.match(aviso, /carro \(placa AAA1A11, BBB2B22 → AAA1A11, CCC3C33\)/);
});

test('placa a menos também é mudança de carro', () => {
  const carreta = pedido('3878', [entrega({ placa: 'AAA-1A11 BBB-2B22' }), entrega({ pedido_jbs: '2' })]);
  assert.match(mudancasDoPedido(fonte(), [carreta])[0], /carro/);
});

test('troca de motorista é avisada', () => {
  const [aviso] = mudancasDoPedido(fonte({ motoristas: ['PEDRO LIMA'] }), [feito]);
  assert.match(aviso, /motorista de JOÃO DA SILVA para PEDRO LIMA/);
});

test('motorista e transportadora que o pedido não tem anotados não geram aviso; a placa que chegou depois, sim', () => {
  const semTransporte = pedido('3878', [entrega({ placa: '', motorista: '', transportadora: '' }), entrega({ pedido_jbs: '2', placa: '' })]);
  assert.deepEqual(mudancasDoPedido(fonte({ placas: [] }), [semTransporte]), []);
  assert.match(mudancasDoPedido(fonte(), [semTransporte])[0], /carro \(placa informada: AAA1A11\)/);
});

test('entrega da instrução que o pedido não tem: avisa qual falta', () => {
  const [aviso] = mudancasDoPedido(fonte({ pedidosJbs: ['1', '2', '3', '4'] }), [feito]);
  assert.match(aviso, /entregas que faltam: pedido JBS 3; pedido JBS 4/);
});

test('entrega que falta e já está em outro pedido diz em qual', () => {
  const outro = pedido('3880', [entrega({ pedido_jbs: '3', inst_filial: '500009' })]);
  const [aviso] = mudancasDoPedido(fonte({ pedidosJbs: ['1', '2', '3'] }), [feito, outro]);
  assert.match(aviso, /pedido JBS 3 \(já está no pedido nº 3880\)/);
});

test('pedido de dois carros: o carro da outra Inst. Filial não conta como mudança', () => {
  const dois = pedido('3878', [
    entrega(),
    entrega({ pedido_jbs: '2', inst_filial: '500002', placa: 'DDD-4D44', motorista: 'Outro', transportadora: 'Beta' }),
  ]);
  assert.deepEqual(mudancasDoPedido(fonte({ pedidosJbs: ['1'] }), [dois]), []);
  assert.match(mudancasDoPedido(fonte({ pedidosJbs: ['1'], placas: ['ZZZ9Z99'] }), [dois])[0], /placa AAA1A11 → ZZZ9Z99/);
});

test('vários motivos juntos saem num aviso só', () => {
  const [aviso, ...resto] = mudancasDoPedido(fonte({ placas: ['ZZZ9Z99'], pedidosJbs: ['1', '2', '5'], entrega: '18/12/2026' }), [feito]);
  assert.equal(resto.length, 0);
  assert.match(aviso, /carro .* e entregas que faltam: pedido JBS 5 e data de entrega de 17\/12\/2026 para 18\/12\/2026/);
});

const { montarPedidoInstrucao } = await import('../server/emissor/emissorJbsMontagem.js' as string);

test('pedido com duas cargas na mesma instrução avisa que só a primeira entrou', () => {
  const cadastro = { clientes: [], produtos: [], unidades: [] };
  const carga = { instrucao: '9', inst_filial: '5', unidade: 'RED', escala: '1', dt_embarque: '', dt_entrega: '', itens: [] };
  const pedido = { numero: '77', representante_codigo: '0', operacao: 9, cargas: [carga, { ...carga }], observacoes: [] };
  const montado = montarPedidoInstrucao(cadastro, [pedido]);
  assert.ok(montado.avisos.some((a: string) => /Pedido JBS 77 tem 2 cargas/.test(a)));
});

const { descricaoDaTroca } = await import('../server/cargas/transporteInstrucao.js' as string);

test('troca de carro vinda de PDF de instrução novo é descrita; igual não é', () => {
  const antes = { placas: ['AAA1A11'], motoristas: ['JOAO'], transportadoras: ['ALFA'] };
  assert.equal(descricaoDaTroca(antes, { ...antes }), '');
  assert.equal(descricaoDaTroca(antes, { ...antes, placas: ['BBB2B22'] }), 'placa AAA1A11 → BBB2B22');
  assert.equal(descricaoDaTroca(antes, { ...antes, placas: [] }), '');
  assert.match(descricaoDaTroca(antes, { placas: ['AAA1A11'], motoristas: ['PEDRO'], transportadoras: ['BETA'] }), /motorista JOAO → PEDRO; transportadora ALFA → BETA/);
});

const { alteracoesDoPedido } = await import('../server/emissor/emissorJbsMontagem.js' as string);

test('alterações vêm separadas por assunto, com antes e depois, e batem com o aviso em texto', () => {
  const f = fonte({ placas: ['ZZZ9Z99'], motoristas: ['PEDRO LIMA'], pedidosJbs: ['1', '2', '5'] });
  const [alt] = alteracoesDoPedido(f, [feito]);
  assert.equal(alt.numero, '3878');
  assert.deepEqual(alt.itens.map((i: { tipo: string }) => i.tipo), ['carro', 'motorista', 'entregas']);
  assert.deepEqual([alt.itens[0].antes, alt.itens[0].depois], ['AAA1A11', 'ZZZ9Z99']);
  assert.deepEqual(alt.itens[2].lista, ['pedido JBS 5']);
  assert.equal(
    mudancasDoPedido(f, [feito])[0],
    `Pedido nº 3878: mudou ${alt.itens.map((i: { texto: string }) => i.texto).join(' e ')}. Atualize o pedido.`,
  );
});

test('instrução que mudou de número (mesmo pedido JBS) avisa a nova Inst. Filial e compara o carro certo', () => {
  const dois = pedido('3878', [
    entrega(),
    entrega({ pedido_jbs: '2', inst_filial: '500002', placa: 'DDD-4D44', motorista: 'Outro', transportadora: 'Beta' }),
  ]);
  // o pedido JBS 1 passou da Inst. Filial 500001 para 500009, com a mesma placa: só a instrução mudou
  const [aviso] = mudancasDoPedido(fonte({ instFilial: '500009', pedidosJbs: ['1'] }), [dois]);
  assert.match(aviso, /Inst\. Filial de 500001 para 500009\. Atualize/);
  const [alt] = alteracoesDoPedido(fonte({ instFilial: '500009', pedidosJbs: ['1'], placas: ['ZZZ9Z99'] }), [dois]);
  assert.deepEqual(alt.itens.map((i: { tipo: string }) => i.tipo), ['instfilial', 'carro']);
  assert.equal(alt.itens[1].antes, 'AAA1A11');
});
