import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const XLSX = createRequire(import.meta.url)('xlsx');
const { guardarInstrucoesDoAnexo } = await import('../server/email/instrucoesDoEmail.js' as string);

const CABECALHO = [
  'Pedido', 'Nome Instrução', 'Código Instrução', 'Código Instrução Filial', 'Peso Embarcado', 'Total',
  'Data do Faturamento', 'Nome do Terceiro', 'Cidade', 'Número Documento', 'Série Documento',
  'Tipo de Faturamento', 'Empresa de Entrega', 'Situação do Pedido',
];
const VENDA = [68686819, '68686819-1', 26560750, 931252, 14600, 423400, 46372, 'D RODRIGUES TAVARES', 'NATAL', 566595, '1', '1 - VENDA', 'BAR', 'Faturado'];

const xlsx = (linhas: unknown[][]) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([CABECALHO, ...linhas]), 'Plan1');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
};

test('o relatório que chegou por e-mail alimenta as instruções do relatório', () => {
  const db = new DatabaseSync(':memory:');
  const r = guardarInstrucoesDoAnexo(db, xlsx([VENDA]), {});
  assert.equal(r.guardadas, 1);
  const linha = db.prepare('SELECT inst_filial, instrucao, unidade FROM instrucoes_do_relatorio').get();
  assert.deepEqual({ ...linha }, { inst_filial: '931252', instrucao: '26560750', unidade: 'BAR' });
});

test('arquivo que não é planilha de faturamento não derruba: devolve zero e o motivo', () => {
  const db = new DatabaseSync(':memory:');
  const r = guardarInstrucoesDoAnexo(db, Buffer.from('lixo'), {});
  assert.equal(r.guardadas, 0);
  assert.ok(r.motivo);
});

test('não deixa arquivo temporário para trás', () => {
  const antes = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('hajan-fat-')).length;
  guardarInstrucoesDoAnexo(new DatabaseSync(':memory:'), xlsx([VENDA]), {});
  assert.equal(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('hajan-fat-')).length, antes);
  void path;
});
