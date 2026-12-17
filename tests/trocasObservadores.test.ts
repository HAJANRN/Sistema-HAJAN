import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const { observadosDasInstrucoes, observadosDaCarteira, observadosDoRelatorio, observadosDasNotas } = await import('../server/trocasObservadores.js' as string);

test('instruções: um por pedido JBS e Inst. Filial; vale a instrução recebida por último', () => {
  const instrucoes = [
    { chave: '26382453|737292', instFilial: '737.292', pedidosJbs: ['1', '2'] },
    { chave: '26382999|737477', instFilial: '737477', pedidosJbs: ['2'] },
    { chave: '26000000|', instFilial: '', pedidosJbs: ['9'] },
  ];
  const recebidas = new Map([
    ['26382453|737292', { recebidoEm: '2026-12-14T10:00:00Z' }],
    ['26382999|737477', { recebidoEm: '2026-12-16T10:00:00Z' }],
  ]);
  assert.deepEqual(observadosDasInstrucoes(instrucoes, recebidas), [
    { pedidoJbs: '1', instFilial: '737292', fonte: 'instrucao' },
    { pedidoJbs: '2', instFilial: '737477', fonte: 'instrucao' },
  ]);
});

test('carteira: só pedidos do representante HAJAN e cargas com Inst. Filial', () => {
  const pedidos = [
    { numero: '10', representante_codigo: '1677169', cargas: [{ inst_filial: '500001' }, { inst_filial: '' }] },
    { numero: '11', representante_codigo: '999', cargas: [{ inst_filial: '500002' }] },
  ];
  assert.deepEqual(observadosDaCarteira(pedidos), [{ pedidoJbs: '10', instFilial: '500001', fonte: 'carteira' }]);
});

test('relatório: só pedido faturado em uma única Inst. Filial', () => {
  const pedidos = [
    { pedido: '1', filiais: new Set(['500001']) },
    { pedido: '2', filiais: new Set(['500001', '500002']) },
  ];
  assert.deepEqual(observadosDoRelatorio(pedidos), [{ pedidoJbs: '1', instFilial: '500001', fonte: 'relatorio' }]);
});

const bancoDeNotas = (notas: Array<[string, string, string]>) => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE emissor_clientes (nome_formatado TEXT, cnpj TEXT)');
  db.exec('CREATE TABLE notas_drive (chave TEXT PRIMARY KEY, inst_filial TEXT, documento TEXT, situacao TEXT, emissao TEXT)');
  db.prepare('INSERT INTO emissor_clientes VALUES (?, ?)').run('D RODRIGUES TAVARES FILIAL (3959975)', '39.267.138/0003-59');
  notas.forEach(([filial, documento, emissao], i) =>
    db.prepare('INSERT INTO notas_drive VALUES (?, ?, ?, ?, ?)').run(`n${i}`, filial, documento, '', emissao));
  return db;
};
const clones = [{
  numero: '3881', categoria: 'CXS', data_pedido: '14/12/2026',
  entregas: [{ cliente: 'D RODRIGUES TAVARES FILIAL (3959975)', pedido_jbs: '68644830', inst_filial: '737292' }, { cliente: 'SEM CNPJ (1)', pedido_jbs: '5' }],
}];

test('notas: uma Inst. Filial para o CNPJ do cliente vira observação', () => {
  const db = bancoDeNotas([['737477', '39267138000359', '2026-12-15T10:00:00']]);
  assert.deepEqual(observadosDasNotas(db, clones), [{ pedidoJbs: '68644830', instFilial: '737477', fonte: 'nota' }]);
});

test('notas: duas Inst. Filiais para o mesmo CNPJ, ou nota anterior ao pedido, não geram nada', () => {
  const duas = bancoDeNotas([['737477', '39267138000359', '2026-12-15T10:00:00'], ['737292', '39267138000359', '2026-12-15T11:00:00']]);
  assert.deepEqual(observadosDasNotas(duas, clones), []);
  const antiga = bancoDeNotas([['737477', '39267138000359', '2026-11-01T10:00:00']]);
  assert.deepEqual(observadosDasNotas(antiga, clones), []);
});

test('notas: banco sem a tabela devolve lista vazia', () => {
  assert.deepEqual(observadosDasNotas(new DatabaseSync(':memory:'), clones), []);
});

test('notas: cliente com duas entregas em andamento é ambíguo e não gera observação', () => {
  const db = bancoDeNotas([['737477', '39267138000359', '2026-12-15T10:00:00']]);
  const duplo = [
    ...clones,
    { numero: '3890', categoria: 'CXS', data_pedido: '14/12/2026', entregas: [{ cliente: 'D RODRIGUES TAVARES FILIAL (3959975)', pedido_jbs: '777', inst_filial: '999' }] },
  ];
  assert.deepEqual(observadosDasNotas(db, duplo), []);
});
