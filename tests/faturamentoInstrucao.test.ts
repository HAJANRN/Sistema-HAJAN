import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const XLSX = require('xlsx');
const { parseFaturamentoFile } = await import('../server/parsers/faturamento.js' as string);

const CABECALHO = [
  'Pedido', 'Nome Instrução', 'Código Instrução', 'Código Instrução Filial', 'Peso Embarcado', 'Total',
  'Data do Faturamento', 'Nome do Terceiro', 'Cidade', 'Número Documento', 'Série Documento',
  'Tipo de Faturamento', 'Empresa de Entrega', 'Situação do Pedido',
];

function planilha(cabecalho: string[], linhas: unknown[][]) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'fat-'));
  const arquivo = path.join(pasta, 'FATURAMENTO TESTE.xlsx');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([cabecalho, ...linhas]), 'Plan1');
  XLSX.writeFile(wb, arquivo);
  return arquivo;
}

const VENDA = [68686819, '68686819-1', 26560750, 931252, 14600, 423400, 46372, 'D RODRIGUES TAVARES', 'NATAL', 566595, '1', '1 - VENDA', 'BAR', 'Faturado'];

test('o grupo da instrução filial leva o Código Instrução e a unidade', () => {
  const r = parseFaturamentoFile(planilha(CABECALHO, [VENDA]));
  assert.equal(r.ok, true);
  const g = r.groups[0];
  assert.equal(g.billing.instructionNumber, '26560750');
  assert.equal(g.billing.instructionCode, '931252');
  assert.equal(g.company, 'BAR');
});

test('sem a coluna Código Instrução o campo fica nulo', () => {
  const semColuna = CABECALHO.filter((c) => c !== 'Código Instrução');
  const linha = VENDA.filter((_, i) => i !== 2);
  const r = parseFaturamentoFile(planilha(semColuna, [linha]));
  assert.equal(r.ok, true);
  assert.equal(r.groups[0].billing.instructionNumber, null);
  assert.equal(r.groups[0].billing.instructionCode, '931252');
});
