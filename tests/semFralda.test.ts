import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exigeSemFralda, quantidadeFixa } from '../src/montagem/regrasClientes.ts';
import { agulhaDeVaca, aplicarSemFralda } from '../src/montagem/semFralda.ts';

const s = await import('../server/montagem/regrasClientesPcs.js' as string);
const { DatabaseSync } = await import('node:sqlite');
const db = new DatabaseSync(':memory:');
s.prepararRegras(db);
const regras = s.listarRegras(db);

const catalogo = [
  { codigo: '367630', descricao: 'P. Agulha Boi S/ Fralda', unidade: 'kg', peso: 1, categoria: 'PÇS' },
  { codigo: '-367630', descricao: 'P. Agulha Boi S/ Fralda', unidade: 'pç', peso: 15, categoria: 'PÇS' },
  { codigo: '371842', descricao: 'P. Agulha Boi', unidade: 'kg', peso: 1, categoria: 'PÇS' },
  { codigo: '371831', descricao: 'P. Agulha Boi Casado', unidade: 'pç', peso: 16.5, categoria: 'PÇS' },
  { codigo: '206', descricao: 'P. Agulha Vaca', unidade: 'kg', peso: 1, categoria: 'PÇS' },
  { codigo: '372640', descricao: 'Ponta de Agulha Congelado', unidade: 'kg', peso: 1, categoria: 'CXS' },
];
const item = (codigo: string, qtd: number, unidade = 'kg', peso = 1) => ({ codigo, descricao: 'x', qtd, unidade, peso, preco: 10 });
const parada = (nome: string, produtos: ReturnType<typeof item>[]) => ({ chave: nome, nome, cidade: null, uf: null, grupo_id: null, kg: 0, produtos });
const aplicar = (paradas: ReturnType<typeof parada>[]) => aplicarSemFralda(paradas, catalogo, (p) => exigeSemFralda(regras, p.nome));

test('os clientes combinados só levam ponta de agulha sem fralda', () => {
  for (const nome of [
    'CENTRAL DIST. REDE MAIS (2124487)',
    'I L SUPERMERCADOS RUSSAS',
    'I L SUPERMERCADOS LIMOEIRO DO NORTE',
    'I L SUPERMERCADOS ARACATI (4232085)',
    'CENTRAL DIST. QUEIROZ (2024339)',
    'DIST. CARNES FRIOS FILIAL (2373544)',
    'FRIG. ESTRELA SALGUEIRO',
    'FRIGORIFICO DUBAIÃO (3758403)',
  ]) {
    assert.ok(exigeSemFralda(regras, nome), nome);
  }
  for (const nome of ['MIRASSOL ATACADO', 'DIST. CARNES FRIOS (1740301)', 'MERCANTIL ESTRELA', 'HIPER QUEIROZ ASSU']) {
    assert.ok(!exigeSemFralda(regras, nome), nome);
  }
});

test('CD Queiroz também tem quantidade fixa', () => {
  assert.ok(quantidadeFixa(regras, 'CENTRAL DIST. QUEIROZ (2024339)'));
});

test('ponta de agulha de boi vira a sem fralda, em kg ou em peça', () => {
  const { paradas, trocas } = aplicar([parada('I L SUPERMERCADOS RUSSAS', [item('371842', 200), item('371831', 4, 'pç', 16.5)])]);
  assert.deepEqual(
    paradas[0].produtos?.map((p) => [p.codigo, p.qtd, p.unidade, p.peso, p.preco]),
    [['367630', 200, 'kg', 1, 10], ['-367630', 4, 'pç', 15, 10]],
  );
  assert.equal(paradas[0].kg, 260);
  assert.equal(trocas.length, 2);
});

test('junta com a sem fralda que já estava na loja', () => {
  const { paradas } = aplicar([parada('FRIG. ESTRELA SALGUEIRO', [item('367630', 100), item('371842', 50)])]);
  assert.deepEqual(paradas[0].produtos?.map((p) => [p.codigo, p.qtd]), [['367630', 150]]);
});

test('outros clientes, a de vaca e a caixaria não são trocadas', () => {
  const paradas = [
    parada('MIRASSOL ATACADO', [item('371842', 100)]),
    parada('I L SUPERMERCADOS RUSSAS', [item('206', 100), item('372640', 10), item('367630', 5)]),
  ];
  const r = aplicar(paradas);
  assert.equal(r.paradas, paradas);
  assert.deepEqual(r.trocas, []);
  assert.deepEqual(paradas[1].produtos.map((p) => agulhaDeVaca(p, catalogo)), [true, false, false]);
});

// é como o site deixa o cadastro (pesoPecas): um código só, em peça, e a linha pode ir em kg
test('com o cadastro unificado, peça e kg viram o mesmo código', () => {
  const unificado = [
    { codigo: '367630', descricao: 'P. Agulha Boi S/ Fralda', unidade: 'pç', peso: 15, categoria: 'PÇS' },
    { codigo: '371842', descricao: 'P. Agulha Boi', unidade: 'pç', peso: 15, categoria: 'PÇS' },
  ];
  const { paradas } = aplicarSemFralda(
    [parada('I L SUPERMERCADOS RUSSAS', [item('371842', 10, 'pç', 15)]), parada('FRIG. ESTRELA SALGUEIRO', [item('371842', 90)])],
    unificado,
    (p) => exigeSemFralda(regras, p.nome),
  );
  assert.deepEqual(paradas.map((p) => p.produtos?.map((i) => [i.codigo, i.unidade, i.peso])), [[['367630', 'pç', 15]], [['367630', 'kg', 1]]]);
});
