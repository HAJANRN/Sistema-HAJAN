import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import XLSX from 'xlsx';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-teste-fat-'));
process.env.FRIBOI_DB = path.join(dir, 'hajan.db');
const store = await import('../server/base/store.js' as string);
const { aplicarFaturamentoDoEmail } = await import('../server/faturamento/faturamentoDoEmail.js' as string);
store.initStore();

const planilha = (kg: number) => {
  const linhas = [
    ['Pedido', 'Nome Instrução', 'Código Instrução Filial', 'Peso Embarcado', 'Total', 'Data do Faturamento', 'Nome do Terceiro', 'Número Documento'],
    ['68700000', 'BITRUCK HAJAN 2677 AAA', '203631', kg, 100, '22/12/2026', 'MERCADO UM', '77018'],
  ];
  const livro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(livro, XLSX.utils.aoa_to_sheet(linhas), 'Plan1');
  return XLSX.write(livro, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
};

test('o relatório que chega por e-mail aparece no pedido; o mais novo substitui o anterior', () => {
  store.upsertOrder(
    { id: 'pcs-77', type: 'PCS', number: 2677, revision: 'R0', route: 'AAA', shipDate: '2026-12-22', deliveryDate: '2026-12-23', deliveries: [] },
    { file: 'pcs-77.xlsx', mtime: 1 },
  );
  aplicarFaturamentoDoEmail(planilha(900), 'FATURAMENTO HAJAN DEZ.xlsx');
  assert.equal(store.getOrder('pcs-77').billing.kg, 900);
  assert.equal(store.getOrder('pcs-77').branchInstruction, '203.631');
  aplicarFaturamentoDoEmail(planilha(934), 'FATURAMENTO HAJAN DEZ.xlsx');
  assert.equal(store.getOrder('pcs-77').billing.kg, 934);
});

test('planilha que não é o relatório não mexe nos pedidos', () => {
  assert.equal(aplicarFaturamentoDoEmail(Buffer.from('nada'), 'x.xlsx'), null);
});
