import assert from 'node:assert/strict';
import { test } from 'node:test';

const { sugerirCargas } = await import('../server/cargas/cargasSugeridas.js' as string);

let seq = 0;
const pedido = (itens: [string, number, string?][], extra: Record<string, unknown> = {}) => {
  seq += 1;
  return {
    numero: String(seq),
    cliente: `CLIENTE ${seq}`,
    cidade: 'NATAL',
    embarque: '2026-12-10',
    entrega: '2026-12-14',
    filial: 'MTZ',
    situacao: 'mtz',
    conferir: null,
    itens: itens.map(([codigo, kg, descricao]) => ({ codigo, kg, descricao: descricao ?? `PRODUTO ${codigo} CONGELADO` })),
    kg: itens.reduce((a, i) => a + i[1], 0),
    ...extra,
  };
};
const estoque = (unidade: string, codigo: string, disponibilidade: number, data = '2026-12-10', temperatura = 'CONGELADO') => ({
  data,
  unidade,
  temperatura,
  codigo,
  disponibilidade,
});
const alocadoEm = (filial: string) => pedido([['999', 1]], { situacao: 'alocado', filial });
const total = (lista: { kg: number }[]) => lista.reduce((a, c) => a + c.kg, 0);
const resumo = (r: { cargas: { unidade: string; kg: number }[] }) => r.cargas.map((c) => [c.unidade, c.kg]);

test('fecha um caminhão', () => {
  const r = sugerirCargas({ pedidos: [pedido([['1', 16000]])], linhas: [estoque('DMT', '1', 28000)] });
  assert.deepEqual(resumo(r), [['DMT', 16000]]);
  assert.equal(r.cargas[0].capacidade, 16000);
  assert.equal(r.cargas[0].fecha, true);
  assert.equal(r.cargas[0].previsao, false);
  assert.deepEqual(r.faltas, []);
});

test('usa carreta quando falta 28 t ou mais', () => {
  const r = sugerirCargas({ pedidos: [pedido([['1', 28000]])], linhas: [estoque('DMT', '1', 30000)] });
  assert.equal(r.cargas[0].capacidade, 28000);
  assert.equal(r.cargas[0].fecha, true);
});

test('não promete o mesmo quilo duas vezes, nem em datas diferentes', () => {
  const pedidos = [pedido([['1', 8000]]), pedido([['1', 8000]], { embarque: '2026-12-11' })];
  const linhas = [estoque('SEN', '1', 10000, '2026-12-10'), estoque('SEN', '1', 10000, '2026-12-11')];
  const r = sugerirCargas({ pedidos, linhas });
  assert.deepEqual(resumo(r), [
    ['SEN', 8000],
    ['SEN', 2000],
  ]);
  assert.equal(total(r.faltas), 6000);
});

test('divide um pedido entre unidades e mostra o que falta', () => {
  const r = sugerirCargas({ pedidos: [pedido([['151', 28000]])], linhas: [estoque('SEN', '151', 12700), estoque('PDP', '151', 5300)] });
  assert.deepEqual(resumo(r), [
    ['SEN', 12700],
    ['PDP', 5300],
  ]);
  assert.equal(total(r.faltas), 10000);
});

test('não mistura temperatura nem região', () => {
  const pedidos = [
    pedido([['1', 2000]]),
    pedido([['40', 2000, 'COXAO MOLE BOVINO RESFRIADO']]),
    pedido([['1', 2000]], { cidade: 'MOSSORO' }),
    pedido([['1', 2000]], { cidade: 'PARNAMIRIM' }),
  ];
  const linhas = [estoque('DMT', '1', 20000), estoque('DMT', '40', 5000, '2026-12-10', 'RESFRIADO')];
  const r = sugerirCargas({ pedidos, linhas });
  assert.deepEqual(
    r.cargas.map((c: { regiao: string; temperatura: string; kg: number }) => [c.regiao, c.temperatura, c.kg]).sort(),
    [
      ['Grande Natal', 'CONGELADO', 4000],
      ['Grande Natal', 'RESFRIADO', 2000],
      ['MOSSORO', 'CONGELADO', 2000],
    ],
  );
});

test('data além da planilha vira previsão', () => {
  const r = sugerirCargas({ pedidos: [pedido([['1', 2000]], { embarque: '2026-12-20' })], linhas: [estoque('DMT', '1', 5000, '2026-12-12')] });
  assert.equal(r.cargas[0].previsao, true);
  assert.equal(r.cargas[0].kg, 2000);
});

test('unidade que já atende a HAJAN vem primeiro', () => {
  const r = sugerirCargas({ pedidos: [alocadoEm('SEN'), pedido([['1', 10000]])], linhas: [estoque('SEN', '1', 3000), estoque('CGR', '1', 9000)] });
  assert.deepEqual(resumo(r), [
    ['SEN', 3000],
    ['CGR', 7000],
  ]);
  assert.deepEqual(
    r.cargas.map((c: { outraUnidade: boolean }) => c.outraUnidade),
    [false, true],
  );
});

test('disponibilidade negativa vale zero', () => {
  const r = sugerirCargas({ pedidos: [pedido([['1', 2000]])], linhas: [estoque('DMT', '1', -500)] });
  assert.deepEqual(r.cargas, []);
  assert.equal(total(r.faltas), 2000);
});

test('não cria carga picada', () => {
  const r = sugerirCargas({ pedidos: [pedido([['1', 5000]])], linhas: [estoque('DMT', '1', 300)] });
  assert.deepEqual(r.cargas, []);
  assert.equal(total(r.faltas), 5000);
});

test('carga pequena vale quando leva tudo o que falta', () => {
  const r = sugerirCargas({ pedidos: [pedido([['248', 60]])], linhas: [estoque('DMT', '248', 300)] });
  assert.deepEqual(resumo(r), [['DMT', 60]]);
});

test('sem estoque tudo vira falta; sem filial e conferir ficam fora', () => {
  const sem = pedido([['1', 100]], { situacao: 'sem-filial', filial: '' });
  const ruim = pedido([['1', 100]], { conferir: 'mais de uma linha de carga no pedido' });
  const r = sugerirCargas({ pedidos: [pedido([['1', 2000]]), sem, ruim], linhas: [] });
  assert.deepEqual(r.cargas, []);
  assert.equal(total(r.faltas), 2000);
  assert.deepEqual(
    r.semFilial.map((p: { numero: string }) => p.numero),
    [sem.numero],
  );
  assert.deepEqual(
    r.conferir.map((p: { numero: string }) => p.numero),
    [ruim.numero],
  );
});

test('unidade que não enche a carreta fecha um caminhão', () => {
  const r = sugerirCargas({ pedidos: [pedido([['1', 28000]])], linhas: [estoque('DMT', '1', 20800)] });
  assert.deepEqual(
    r.cargas.map((c: { kg: number; capacidade: number; fecha: boolean }) => [c.kg, c.capacidade, c.fecha]),
    [
      [16000, 16000, true],
      [4800, 16000, false],
    ],
  );
  assert.equal(total(r.faltas), 7200);
});

test('estoque que cai num dia seguinte não é prometido antes', () => {
  const linhas = [estoque('SEN', '1', 10000, '2026-12-10'), estoque('SEN', '1', 3000, '2026-12-11'), estoque('SEN', '1', 12000, '2026-12-12')];
  const pedidos = [pedido([['1', 8000]]), pedido([['1', 8000]], { embarque: '2026-12-12' })];
  const r = sugerirCargas({ pedidos, linhas });
  assert.deepEqual(
    r.cargas.map((c: { embarque: string; kg: number }) => [c.embarque, c.kg]),
    [
      ['2026-12-10', 3000],
      ['2026-12-12', 8000],
    ],
  );
  const negativo = sugerirCargas({ pedidos: [pedido([['1', 2000]])], linhas: [estoque('SEN', '1', 3000), estoque('SEN', '1', -5000, '2026-12-11')] });
  assert.deepEqual(negativo.cargas, []);
});
