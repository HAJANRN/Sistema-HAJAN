import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import XLSX from 'xlsx';

const { parseOrderXlsx } = await import('../server/parsers/orderXlsx.js' as string);

test('a entrega com várias linhas na planilha guarda todos os produtos, somando o repetido', () => {
  const linhas = [
    ['Pedido HAJAN CXS nº 3862 - R0 SEN'],
    ['ENT.', 'EMPRESA', 'PRODUTOS', 'QTD CXS', 'NF', 'TOTAL'],
    [3, 'MERCADO UM (3959975)', '151-Fígado Congelado', 145, 183091, 14000],
    [3, 'MERCADO UM (3959975)', '151-Fígado Congelado', 288, 183092, 14000],
    [3, 'MERCADO UM (3959975)', '119-Língua Congelada', 98, 183093, 14000],
    [null, 'TOTAL', null, null, null, 14000],
    ['CIF  -  EMBARQUE: 07/12/26 - ENTREGA: 12/12/26'],
  ];
  const livro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(livro, XLSX.utils.aoa_to_sheet(linhas), 'Pedidos');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-linhas-'));
  const arquivo = path.join(dir, 'Pedido HAJAN CXS nº 3862 - R0 SEN (FRIBOI)-Anotações.xlsx');
  XLSX.writeFile(livro, arquivo);

  const lido = parseOrderXlsx(arquivo);

  assert.equal(lido.deliveries.length, 1);
  assert.deepEqual(
    lido.deliveries[0].items.map((i: { code: string; boxes: number }) => [i.code, i.boxes]),
    [['151', 433], ['119', 98]],
  );
});
