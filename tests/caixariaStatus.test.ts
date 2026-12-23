import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const { emitidoDoPayload, mudancasDoPedido, statusPedidoHajan } = await import(
  '../server/emissor/emissorJbsMontagem.js' as string
);
const { emitidosDasCargas } = await import('../server/emissor/emissorJbs.js' as string);

const DIA = 86_400_000;
const iso = (dias: number) => new Date(Date.now() - dias * DIA).toISOString().slice(0, 10);

function cargas() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE orders (type TEXT, number TEXT, ship_date TEXT, delivery_date TEXT,
    delivery_date_override TEXT,
    branch_instruction TEXT, branch_instruction_auto INTEGER)`);
  const inserir = db.prepare(
    'INSERT INTO orders (type, number, ship_date, delivery_date, branch_instruction, branch_instruction_auto) VALUES (?, ?, ?, ?, ?, 1)',
  );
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

test('data-base da carga considera a alteração manual', () => {
  const db = cargas();
  db.prepare("UPDATE orders SET delivery_date_override = '2099-12-31' WHERE number = '9001'").run();
  assert.equal(
    emitidosDasCargas(db).find((carga: { numero: string }) => carga.numero === '9001')?.entrega,
    '31/12/2099',
  );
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
  // Inst. Filial outra e pedido JBS diferente: é outro pedido, não aviso
  assert.deepEqual(mudancasDoPedido(novo({ instFilial: '999999', pedidosJbs: ['68999999'], placas: ['BBB2B22'] }), [feito]), []);
  // a instrução mudou de número mas o pedido JBS é o mesmo: avisa
  assert.match(
    mudancasDoPedido(novo({ instFilial: '999999', placas: ['BBB2B22'] }), [feito])[0],
    /Inst\. Filial de 111111 para 999999 e carro \(placa AAA1A11 → BBB2B22\)/,
  );
  assert.deepEqual(mudancasDoPedido(novo({ unidade: 'BBB', pedidosJbs: ['1'] }), [feito]), []);
});

test('junta as fontes do mesmo pedido antes de comparar', () => {
  const semana = { numero: '9001', sigla: 'AAA', pedidosJbs: new Set(), instFiliais: new Set() };
  assert.equal(mudancasDoPedido(novo({ placas: ['BBB2B22'] }), [semana, feito]).length, 1);
});

test('Inst. Filial gravada com ponto, como o sistema preenche, também conta', () => {
  const db = cargas();
  db.prepare('INSERT INTO orders (type, number, ship_date, delivery_date, branch_instruction, branch_instruction_auto) VALUES (?, ?, ?, ?, ?, 1)').run('CXS', '9004', iso(5), iso(2), '500.123 / 1.234.567');
  const emitidos = emitidosDasCargas(db);
  for (const instFilial of ['500123', '1234567']) {
    assert.deepEqual(statusPedidoHajan(instrucao(instFilial), emitidos).numeros, ['9004']);
  }
});

const feitoCompleto = emitidoDoPayload('9002', {
  unidade: 'AAA - TESTE',
  data_embarque: '01/12/2026',
  data_entrega: '05/12/2026',
  entregas: [
    {
      pedido_jbs: '68000002',
      inst_filial: '555555',
      placa: 'aaa-1a11',
      transportadora: 'Alfa Cargas',
      produtos: [
        { codigo: '100', descricao: 'DIANTEIRO', qtd: 10 },
        { codigo: '200', descricao: 'TRASEIRO', qtd: 20 },
      ],
    },
  ],
});
const igual = (over: Record<string, unknown> = {}) => ({
  instFilial: '555555',
  unidade: 'AAA',
  pedidosJbs: ['68000002'],
  placas: ['AAA1A11'],
  transportadoras: ['ALFA CARGAS'],
  embarque: '01/12/2026',
  entrega: '05/12/2026',
  produtos: [
    { codigo: '100', descricao: 'DIANTEIRO', qtd: 10 },
    { codigo: '200', descricao: 'TRASEIRO', qtd: 20 },
  ],
  ...over,
});

test('avisa mudança de data de embarque e de entrega', () => {
  assert.deepEqual(mudancasDoPedido(igual(), [feitoCompleto]), []);
  assert.deepEqual(mudancasDoPedido(igual({ entrega: '06/12/2026' }), [feitoCompleto]), [
    'Pedido nº 9002: mudou data de entrega de 05/12/2026 para 06/12/2026. Atualize o pedido.',
  ]);
  assert.match(mudancasDoPedido(igual({ embarque: '02/12/2026', entrega: '06/12/2026' }), [feitoCompleto])[0], /data de embarque de 01\/12\/2026 para 02\/12\/2026 e data de entrega/);
});

test('avisa produto incluído, retirado e quantidade diferente', () => {
  const [aviso] = mudancasDoPedido(
    igual({ produtos: [{ codigo: '100', descricao: 'DIANTEIRO', qtd: 12 }, { codigo: '300', descricao: 'COSTELA', qtd: 5 }] }),
    [feitoCompleto],
  );
  assert.match(aviso, /quantidade de 100 DIANTEIRO de 10 para 12/);
  assert.match(aviso, /incluído 300 COSTELA/);
  assert.match(aviso, /retirado 200 TRASEIRO/);
});

test('quantidade igual (mesmo somada em várias entregas) e produto repetido não avisam', () => {
  const dividido = emitidoDoPayload('9003', {
    unidade: 'AAA - TESTE',
    entregas: [
      { pedido_jbs: '68000003', inst_filial: '666666', produtos: [{ codigo: '100', descricao: 'DIANTEIRO', qtd: 4 }] },
      { pedido_jbs: '68000004', inst_filial: '666666', produtos: [{ codigo: '100', descricao: 'DIANTEIRO', qtd: 6 }] },
    ],
  });
  const fonte = { instFilial: '666666', unidade: 'AAA', pedidosJbs: ['68000003'], produtos: [{ codigo: '100', descricao: 'DIANTEIRO', qtd: 10 }] };
  assert.deepEqual(mudancasDoPedido(fonte, [dividido]), []);
});

test('sem data ou sem produto de um dos lados, não compara', () => {
  assert.deepEqual(mudancasDoPedido(igual({ embarque: '', entrega: '', produtos: [] }), [feitoCompleto]), []);
  const semDados = emitidoDoPayload('9004', { unidade: 'AAA - TESTE', entregas: [{ pedido_jbs: '68000001', inst_filial: '111111', placa: 'aaa-1a11', transportadora: 'Alfa  Cargas' }] });
  assert.deepEqual(mudancasDoPedido(novo({ embarque: '09/12/2026', produtos: [{ codigo: '1', descricao: 'X', qtd: 1 }] }), [semDados]), []);
});

test('junta datas e produtos das fontes do mesmo pedido', () => {
  const semana = { numero: '9002', sigla: 'AAA', pedidosJbs: new Set(['68000002']), instFiliais: new Set(['555555']) };
  assert.equal(mudancasDoPedido(igual({ entrega: '07/12/2026' }), [semana, feitoCompleto]).length, 1);
});
