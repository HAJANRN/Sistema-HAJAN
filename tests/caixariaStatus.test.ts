import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const { emitidoDoPayload, mudancasDoPedido, statusPedidoHajan } = await import(
  '../server/emissorJbsMontagem.js' as string
);
const { emitidosDasCargas } = await import('../server/emissorJbs.js' as string);

const DIA = 86_400_000;
const iso = (dias: number) => new Date(Date.now() - dias * DIA).toISOString().slice(0, 10);

function cargas() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE orders (type TEXT, number TEXT, ship_date TEXT, delivery_date TEXT,
    branch_instruction TEXT, branch_instruction_auto INTEGER)`);
  const inserir = db.prepare('INSERT INTO orders VALUES (?, ?, ?, ?, ?, 1)');
  inserir.run('CXS', '9001', iso(5), iso(2), '111111 / 222222');
  inserir.run('CXS', '9002', iso(200), iso(197), '333333');
  inserir.run('PÇS', '2001', iso(5), iso(2), '444444');
  inserir.run('CXS', '9003', iso(5), iso(2), null);
  return db;
}

const instrucao = (instFilial: string) => ({
  pedidosJbs: ['68000001'],
  instFilial,
  unidade: 'AAA',
  embarque: '01/12/2026',
  entrega: '05/12/2026',
});

test('Inst. Filial anotada numa carga CXS recente conta como pedido feito', () => {
  const emitidos = emitidosDasCargas(cargas());
  assert.deepEqual(statusPedidoHajan(instrucao('222222'), emitidos), { tipo: 'gerado', numeros: ['9001'] });
  for (const fora of ['333333', '444444', '1']) {
    assert.equal(statusPedidoHajan(instrucao(fora), emitidos).tipo, 'pendente');
  }
});

const feito = emitidoDoPayload('9001', {
  unidade: 'AAA - TESTE',
  data_embarque: '01/12/2026',
  data_entrega: '05/12/2026',
  entregas: [{ pedido_jbs: '68000001', inst_filial: '111111', placa: 'aaa-1a11', transportadora: 'Alfa  Cargas' }],
});
const novo = (over: Record<string, unknown> = {}) => ({
  instFilial: '111111',
  unidade: 'AAA',
  pedidosJbs: ['68000001'],
  placas: ['AAA1A11'],
  transportadoras: ['ALFA CARGAS'],
  ...over,
});

test('avisa troca de carro, de transportadora e de local de carregamento', () => {
  assert.deepEqual(mudancasDoPedido(novo({ placas: ['BBB2B22'] }), [feito]), [
    'Pedido nº 9001: mudou carro (placa AAA1A11 → BBB2B22). Atualize o pedido.',
  ]);
  assert.deepEqual(mudancasDoPedido(novo({ unidade: 'BBB', placas: [], transportadoras: ['BETA'] }), [feito]), [
    'Pedido nº 9001: mudou local de carregamento de AAA para BBB e transportadora de ALFA CARGAS para BETA. Atualize o pedido.',
  ]);
});

test('sem mudança, outra Inst. Filial ou outra unidade não avisam', () => {
  assert.deepEqual(mudancasDoPedido(novo(), [feito]), []);
  assert.deepEqual(mudancasDoPedido(novo({ instFilial: '999999', placas: ['BBB2B22'] }), [feito]), []);
  assert.deepEqual(mudancasDoPedido(novo({ unidade: 'BBB', pedidosJbs: ['1'] }), [feito]), []);
});

test('junta as fontes do mesmo pedido antes de comparar', () => {
  const semana = { numero: '9001', sigla: 'AAA', pedidosJbs: new Set(), instFiliais: new Set() };
  assert.equal(mudancasDoPedido(novo({ placas: ['BBB2B22'] }), [semana, feito]).length, 1);
});

test('Inst. Filial gravada com ponto, como o sistema preenche, também conta', () => {
  const db = cargas();
  db.prepare('INSERT INTO orders VALUES (?, ?, ?, ?, ?, 1)').run('CXS', '9004', iso(5), iso(2), '500.123 / 1.234.567');
  const emitidos = emitidosDasCargas(db);
  for (const instFilial of ['500123', '1234567']) {
    assert.deepEqual(statusPedidoHajan(instrucao(instFilial), emitidos).numeros, ['9004']);
  }
});
