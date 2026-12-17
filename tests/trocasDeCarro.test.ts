import assert from 'node:assert/strict';
import { test } from 'node:test';

const { planejarTrocas } = await import('../server/trocasDeCarro.js' as string);

const produto = (categoria = 'CXS') => ({ codigo: '1', descricao: 'P', qtd: 10, unidade: 'kg', peso: 1, preco: 10, prazo: '28 dias', categoria });
const entrega = (pedido_jbs: string | undefined, inst_filial: string, categoria = 'CXS') => ({
  cliente: `C${pedido_jbs}`, destino: '', operacao: 9, pedido_jbs, inst_filial, instrucao: '26382453', placa: 'SKG-0C68', produtos: [produto(categoria)],
});
const clone = (numero: string, entregas: unknown[], unidade = 'MZL - MOZARLÂNDIA', categoria = 'CXS') => ({ numero, categoria, unidade, entregas });
const vazio = () => ({ vistas: new Map<string, string>(), confirmadas: new Map<string, string>() });
const obs = (pedidoJbs: string, instFilial: string, fonte = 'instrucao') => ({ pedidoJbs, instFilial, fonte });

const dois = () => [
  clone('3877', [entrega('68645472', '737292'), entrega('68634171', '737292')]),
  clone('3881', [entrega('68644830', '737477'), entrega('68634226', '737477')]),
];

test('pedido JBS que mudou de Inst. Filial vira troca para o pedido da filial nova', () => {
  const estado = { ...vazio(), vistas: new Map([['68645472', '737292']]) };
  const plano = planejarTrocas(dois(), [obs('68645472', '737477')], estado);
  assert.deepEqual(plano.trocas, [
    { pedidoJbs: '68645472', instFilial: '737477', fonte: 'instrucao', de: { numero: '3877', categoria: 'CXS' }, para: { numero: '3881', categoria: 'CXS' } },
  ]);
});

test('primeira observação só aprende', () => {
  const plano = planejarTrocas(dois(), [obs('68645472', '737477')], vazio());
  assert.deepEqual(plano.trocas, []);
  assert.deepEqual(plano.aprender, [obs('68645472', '737477')]);
});

test('sem pedido da filial nova, para é null', () => {
  const estado = { ...vazio(), vistas: new Map([['68645472', '737292']]) };
  const plano = planejarTrocas(dois(), [obs('68645472', '999999')], estado);
  assert.equal(plano.trocas.length, 1);
  assert.equal(plano.trocas[0].para, null);
});

test('confirmado não se move por fonte provisória e a tentativa vira travada', () => {
  const estado = { vistas: new Map([['68645472', '737292']]), confirmadas: new Map([['68645472', '737292']]) };
  const plano = planejarTrocas(dois(), [obs('68645472', '737477', 'carteira')], estado);
  assert.deepEqual(plano.trocas, []);
  assert.equal(plano.travadas.length, 1);
  assert.equal(plano.travadas[0].pedidoJbs, '68645472');
});

test('relatório age sem histórico e entra em confirmar', () => {
  const plano = planejarTrocas(dois(), [obs('68645472', '737477', 'relatorio')], vazio());
  assert.equal(plano.trocas.length, 1);
  assert.equal(plano.trocas[0].para?.numero, '3881');
  assert.deepEqual(plano.confirmar, [obs('68645472', '737477', 'relatorio')]);
});

test('relatório que concorda com o sistema só confirma', () => {
  const plano = planejarTrocas(dois(), [obs('68645472', '737292', 'relatorio')], vazio());
  assert.deepEqual(plano.trocas, []);
  assert.equal(plano.confirmar.length, 1);
});

test('pedido JBS em duas Inst. Filiais na mesma leitura só avisa', () => {
  const estado = { ...vazio(), vistas: new Map([['68645472', '737292']]) };
  const plano = planejarTrocas(dois(), [obs('68645472', '737477'), obs('68645472', '737292')], estado);
  assert.deepEqual(plano.trocas, []);
  assert.equal(plano.avisos.length, 1);
});

test('entrega sem pedido_jbs ou com produto PÇS nunca se move', () => {
  const clones = [
    clone('3877', [entrega(undefined, '737292'), entrega('1', '737292', 'PÇS'), entrega('2', '737292')]),
    clone('3881', [entrega('3', '737477')]),
  ];
  const estado = { ...vazio(), vistas: new Map([['1', '737292'], ['2', '737292']]) };
  const plano = planejarTrocas(clones, [obs('1', '737477'), obs('2', '737477')], estado);
  assert.deepEqual(plano.trocas.map((t: { pedidoJbs: string }) => t.pedidoJbs), ['2']);
});

test('origem com uma só entrega não troca e avisa', () => {
  const clones = [clone('3877', [entrega('1', '737292')]), clone('3881', [entrega('3', '737477')])];
  const estado = { ...vazio(), vistas: new Map([['1', '737292']]) };
  const plano = planejarTrocas(clones, [obs('1', '737477')], estado);
  assert.deepEqual(plano.trocas, []);
  assert.equal(plano.avisos.length, 1);
});

test('destino precisa ser da mesma unidade', () => {
  const clones = [
    clone('3877', [entrega('1', '737292'), entrega('2', '737292')]),
    clone('3890', [entrega('3', '737477')], 'RED - REDENÇÃO'),
  ];
  const estado = { ...vazio(), vistas: new Map([['1', '737292']]) };
  const plano = planejarTrocas(clones, [obs('1', '737477')], estado);
  assert.equal(plano.trocas[0].para, null);
});
