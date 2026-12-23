import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as XLSX from 'xlsx';

const { lerPlanilhaEstoque } = await import('../server/vendas/estoqueDisponivel.js' as string);

const CABECALHO = [
  'Produto Código',
  'Descrição Produto',
  'Disponibilidade',
  'Estoque Chão (Kg)',
  'Estoque Pronto',
  'Carteira Alocada',
  'Reprocesso',
  'Prod. Prev Sem Atual',
];

/** Monta um .xlsb pequeno com o desenho da aba real. */
function planilha(linhas: unknown[][], aba = 'DISPONIBILIDADE GERAL'): Buffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linhas), aba);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsb' }) as Buffer;
}

const topo = (data: unknown = '10/12/2026') => [
  ['Data da Disponibilidade', data],
  ['Empresa', 'AFT'],
  [],
  ['AFT  10/12/2026'],
  CABECALHO,
];

const normal = () =>
  planilha([
    ...topo(),
    [121, 'RABO BOV CONG (121)', 16712.118, 0, 17712.118, 1000, 0, 0],
    [396, 'CARNE INDUSTRIAL BOV CONG (396)', '7818.071', null, 7818.071, 8367.96, 0, 0],
    ['Total Geral', 24530.189, 0, 0, 0, 0, 0],
    [999, 'DEPOIS DO TOTAL', 1, 0, 0, 0, 0, 0],
  ]);

const status = (arquivo: Buffer) => {
  try {
    lerPlanilhaEstoque(arquivo);
  } catch (erro) {
    return (erro as { status?: number }).status;
  }
  return undefined;
};

test('lê data, unidade e itens da aba geral', () => {
  const r = lerPlanilhaEstoque(normal());
  assert.equal(r.data, '2026-12-10');
  assert.equal(r.unidade, 'AFT');
  assert.equal(r.itens.length, 2);
  assert.equal(r.itens[0].codigo, '121');
  assert.equal(r.itens[0].descricao, 'RABO BOV CONG (121)');
  assert.equal(r.itens[0].disponibilidade, 16712.118);
  assert.equal(r.itens[0].estoquePronto, 17712.118);
  assert.equal(r.itens[0].carteiraAlocada, 1000);
});

test('para no Total Geral', () => {
  assert.ok(!lerPlanilhaEstoque(normal()).itens.some((i: { codigo: string }) => i.codigo === '999'));
});

test('aceita número como texto e célula vazia como zero', () => {
  const r = lerPlanilhaEstoque(normal());
  assert.equal(r.itens[1].disponibilidade, 7818.071);
  assert.equal(r.itens[1].producaoPrevista, 0);
});

test('recusa arquivo sem a aba DISPONIBILIDADE GERAL', () => {
  assert.equal(status(planilha([...topo(), [1, 'X', 1, 0, 0, 0, 0, 0]], 'OUTRA')), 400);
});

test('recusa data ausente ou inválida', () => {
  assert.equal(status(planilha([...topo('ontem'), [1, 'X', 1, 0, 0, 0, 0, 0]])), 400);
  assert.equal(status(planilha([['Empresa', 'AFT'], CABECALHO, [1, 'X', 1, 0, 0, 0, 0, 0]])), 400);
});

test('recusa buffer que não é planilha', () => {
  assert.equal(status(Buffer.from('isto não é uma planilha')), 400);
  assert.equal(status(Buffer.alloc(0)), 400);
});

test('recusa aba com área gigante (proteção de memória)', () => {
  const muitas = Array.from({ length: 20_001 }, (_, i) => [i + 1, `P${i}`, 1, 0, 0, 0, 0, 0]);
  assert.equal(status(planilha([...topo(), ...muitas])), 400);
});

test('recusa data muito à frente de hoje (não trava a planilha mais recente)', () => {
  const arquivo = planilha([...topo('10/12/2030'), [1, 'X', 1, 0, 0, 0, 0, 0]]);
  assert.throws(() => lerPlanilhaEstoque(arquivo, new Date('2026-12-10T12:00:00Z')), { status: 400 });
  assert.equal(lerPlanilhaEstoque(arquivo, new Date('2030-12-09T12:00:00Z')).data, '2030-12-10');
});

const { lerEstoque } = await import('../server/vendas/estoqueDisponivel.js' as string);
const HOJE = new Date('2026-12-10T12:00:00Z');

test('lerEstoque sem base da tabela dinâmica usa a aba (AFT, congelado)', () => {
  const r = lerEstoque(normal(), HOJE, { base: () => null });
  assert.equal(r.origem, 'aba');
  assert.equal(r.data, '2026-12-10');
  assert.equal(r.linhas.length, 2);
  assert.deepEqual(r.linhas[0], {
    data: '2026-12-10',
    unidade: 'AFT',
    temperatura: 'CONGELADO',
    codigo: '121',
    descricao: 'RABO BOV CONG (121)',
    disponibilidade: 16712.118,
    estoquePronto: 17712.118,
    estoqueChao: 0,
  });
});

test('lerEstoque com a base usa todas as linhas dela e a data da aba', () => {
  const base = [{ data: '2026-12-11', unidade: 'CPG', temperatura: 'RESFRIADO', codigo: '1', descricao: 'X', disponibilidade: 1, estoquePronto: 1, estoqueChao: 0 }];
  const r = lerEstoque(normal(), HOJE, { base: () => base });
  assert.equal(r.origem, 'base');
  assert.equal(r.data, '2026-12-10');
  assert.deepEqual(r.linhas, base);
});

test('lerEstoque volta para a aba quando a base não pode ser lida', () => {
  const r = lerEstoque(normal(), HOJE, {
    base: () => {
      throw Object.assign(new Error('layout'), { layout: true });
    },
  });
  assert.equal(r.origem, 'aba');
});

test('lerEstoque recusa arquivo inválido mesmo com base', () => {
  assert.throws(() => lerEstoque(Buffer.from('lixo'), HOJE, { base: () => [] }), { status: 400 });
});
