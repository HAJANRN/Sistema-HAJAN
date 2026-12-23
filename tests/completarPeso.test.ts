import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completarPeso } from '../src/montagem/completarPeso.ts';
import { quantidadeFixa } from '../src/montagem/regrasClientes.ts';

const s = await import('../server/montagem/regrasClientesPcs.js' as string);
const { DatabaseSync } = await import('node:sqlite');
const db = new DatabaseSync(':memory:');
s.prepararRegras(db);
const regras = s.listarRegras(db);

const item = (qtd: number, peso = 1, unidade = 'kg') => ({ codigo: 'X', descricao: 'X', qtd, unidade, peso, preco: 10 });
const parada = (nome: string, produtos: ReturnType<typeof item>[], over: Record<string, unknown> = {}) => ({
  chave: nome,
  nome,
  cidade: null,
  uf: null,
  grupo_id: null,
  produtos,
  kg: produtos.reduce((s, p) => s + p.qtd * p.peso, 0),
  ...over,
});
const fixaDe = (extra: (p: { nome: string; cliente?: string | null }) => boolean) => (p: { nome: string; cliente?: string | null }) =>
  quantidadeFixa(regras, p.nome, p.cliente) || extra(p);
const total = (paradas: { kg: number | null }[]) => paradas.reduce((s, p) => s + (p.kg ?? 0), 0);

test('os clientes combinados têm quantidade fixa', () => {
  for (const nome of [
    'MIRASSOL ATACADO (4053165)',
    'I L SUPERMERCADOS RUSSAS',
    'I.L. SUPERMERCADOS ARACATI (4232085)',
    'I L SUPERMERCADOS LIMOEIRO DO NORTE',
    'COM. ATACADISTA SBC (2522499)',
    'J L MEDEIROS J. CÂMARA',
    'J L MEDEIROS LEVAMAIS J. CÂMARA (3817881)',
  ]) {
    assert.ok(quantidadeFixa(regras, nome), nome);
  }
  for (const nome of ['I L SUPERMERCADOS (Alto São Manoel)', 'J L MEDEIROS LEVAMAIS MACAU', 'H J L PEIXOTO', 'SUPERMERCADO ARACATI']) {
    assert.ok(!quantidadeFixa(regras, nome), nome);
  }
});

test('o cliente do pedido também conta, além do nome da loja', () => {
  assert.ok(quantidadeFixa(regras, 'LOJA CENTRO', 'MIRASSOL ATACADO (4053165)'));
});

test('completa 16.000 kg na proporção, sem mexer em quem é fixo', () => {
  const paradas = [parada('LOJA A', [item(4000)]), parada('LOJA B', [item(8000)]), parada('MIRASSOL ATACADO', [item(1000)])];
  const r = completarPeso(paradas, fixaDe(() => false));
  assert.equal(total(r.paradas), 16000);
  assert.deepEqual(r.paradas.map((p) => p.kg), [5000, 10000, 1000]);
  assert.equal(r.acrescentado, 3000);
  assert.equal(paradas[0].produtos[0].qtd, 4000, 'não altera a lista recebida');
});

test('peça e caixa sobem em unidades inteiras e chegam perto da meta', () => {
  const r = completarPeso([parada('LOJA A', [item(100, 91, 'pç'), item(333)]), parada('LOJA B', [item(50, 23.5, 'cx')])], () => false);
  for (const p of r.paradas) for (const i of p.produtos ?? []) assert.ok(Number.isInteger(i.qtd));
  assert.ok(Math.abs(total(r.paradas) - 16000) <= 1, String(total(r.paradas)));
});

test('já com 16.000 kg ou mais, nada muda', () => {
  const paradas = [parada('LOJA A', [item(17000)])];
  const r = completarPeso(paradas, fixaDe(() => false));
  assert.equal(r.paradas, paradas);
  assert.equal(r.acrescentado, 0);
});

test('sem quantidade que possa aumentar, nada muda', () => {
  const paradas = [parada('MIRASSOL ATACADO', [item(1000)]), parada('ESC NATAL', [], { kg: 500, origem_kg: 'manual' })];
  const r = completarPeso(paradas, fixaDe(() => false));
  assert.equal(r.paradas, paradas);
  assert.equal(r.acrescentado, 0);
});
