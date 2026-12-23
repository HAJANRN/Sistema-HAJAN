import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zipSync } from 'fflate';

const { lerBaseEstoque } = await import('../server/vendas/estoqueBase.js' as string);

// ── Codificador mínimo do formato binário (BIFF12) do cache da tabela dinâmica ──
const u32 = (n: number) => Buffer.from(new Uint32Array([n]).buffer);
const u16 = (n: number) => Buffer.from(new Uint16Array([n]).buffer);
const f64 = (n: number) => Buffer.from(new Float64Array([n]).buffer);
const wide = (s: string) => Buffer.concat([u32(s.length), Buffer.from(s, 'utf16le')]);
function reg(id: number, corpo: Buffer = Buffer.alloc(0)): Buffer {
  const cab = id < 128 ? [id] : [(id & 0x7f) | 0x80, id >> 7];
  const tam: number[] = [];
  let n = corpo.length;
  do {
    let b = n & 0x7f;
    n >>= 7;
    if (n) b |= 0x80;
    tam.push(b);
  } while (n);
  return Buffer.concat([Buffer.from(cab), Buffer.from(tam), corpo]);
}

type Campo = { nome: string; itens?: (string | number | null)[]; medida?: boolean };
const CAMPOS: Campo[] = [
  { nome: 'Data da Disponibilidade', itens: ['10/12/2026', '11/12/2026'] },
  { nome: 'Empresa', itens: ['AFT', null, 'CPG'] }, // índice 1 = vazio, como no arquivo real
  { nome: 'Produto Código', itens: [121, 40] },
  { nome: 'Produto Descrição', itens: ['RABO BOV CONG (121)', 'COXAO MOLE BOV RESF (40)'] },
  { nome: 'Local Estoque', itens: ['CB/CB-PROD', 'Retido'] },
  { nome: 'Produto Temperatura' },
  { nome: 'Disponibilidade (Kg)', medida: true },
  { nome: 'Estoque Pronto (Kg)', medida: true },
  { nome: 'Estoque Chão (Kg)', medida: true },
];

function definicao(campos: Campo[]): Buffer {
  const partes: Buffer[] = [];
  for (const c of campos) {
    partes.push(reg(183, Buffer.concat([Buffer.alloc(20), wide(c.nome)])));
    partes.push(reg(189, Buffer.concat([u16(0x1b), u32(c.itens?.length ?? 0), Buffer.alloc(2)])));
    if (c.itens) {
      // primeiros itens em bloco agrupado (191), o resto solto, como o Excel grava
      const [primeiro, ...resto] = c.itens;
      const texto = typeof primeiro === 'string';
      if (primeiro !== null && primeiro !== undefined) {
        const corpo = texto ? wide(primeiro as string) : f64(primeiro as number);
        partes.push(reg(191, Buffer.concat([u16(texto ? 2 : 1), u32(1), corpo])));
        partes.push(reg(192));
      }
      for (const item of resto) {
        if (item === null) partes.push(reg(20));
        else partes.push(typeof item === 'string' ? reg(31, wide(item)) : reg(28, f64(item)));
      }
    }
    partes.push(reg(190), reg(184));
  }
  return Buffer.concat(partes);
}

type Linha = { data: number; emp: number; cod: number; desc: number; loc: number; temp: string; disp: number; pronto: number; chao: number };
function registros(linhas: Linha[]): Buffer {
  const corpos = linhas.map((l) =>
    reg(33, Buffer.concat([u32(l.data), u32(l.emp), u32(l.cod), u32(l.desc), u32(l.loc), wide(l.temp), f64(l.disp), f64(l.pronto), f64(l.chao)])),
  );
  return Buffer.concat([reg(193, Buffer.alloc(4)), ...corpos, reg(194)]);
}

const arquivo = (linhas: Linha[], campos = CAMPOS) =>
  Buffer.from(
    zipSync({
      'xl/pivotCache/pivotCacheDefinition2.bin': definicao(campos),
      'xl/pivotCache/pivotCacheRecords2.bin': registros(linhas),
    }),
  );

const base: Linha = { data: 0, emp: 0, cod: 0, desc: 0, loc: 0, temp: 'CONGELADO', disp: 100, pronto: 120, chao: 5 };

test('lê unidade, data, temperatura e produto de cada linha', () => {
  const r = lerBaseEstoque(arquivo([base, { ...base, data: 1, emp: 2, cod: 1, desc: 1, temp: 'RESFRIADO', disp: 7 }]));
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], { data: '2026-12-10', unidade: 'AFT', temperatura: 'CONGELADO', codigo: '121', descricao: 'RABO BOV CONG (121)', disponibilidade: 100, estoquePronto: 120, estoqueChao: 5 });
  assert.equal(r[1].data, '2026-12-11');
  assert.equal(r[1].unidade, 'CPG');
  assert.equal(r[1].temperatura, 'RESFRIADO');
  assert.equal(r[1].codigo, '40');
});

test('soma as linhas do mesmo produto e ignora locais fora de CB/CB-PROD', () => {
  const r = lerBaseEstoque(arquivo([base, { ...base, disp: 50 }, { ...base, loc: 1, disp: 999 }]));
  assert.equal(r.length, 1);
  assert.equal(r[0].disponibilidade, 150);
  assert.equal(r[0].estoquePronto, 240);
});

test('devolve null quando o arquivo não tem a base da tabela dinâmica', () => {
  assert.equal(lerBaseEstoque(Buffer.from(zipSync({ 'xl/workbook.bin': new Uint8Array([1]) }))), null);
  assert.equal(lerBaseEstoque(Buffer.from('não é zip')), null);
});

test('recusa (erro) quando o layout das linhas não bate com o das colunas', () => {
  const quebrada = Buffer.from(
    zipSync({
      'xl/pivotCache/pivotCacheDefinition2.bin': definicao(CAMPOS),
      'xl/pivotCache/pivotCacheRecords2.bin': Buffer.concat([reg(193, Buffer.alloc(4)), reg(33, Buffer.alloc(7)), reg(194)]),
    }),
  );
  assert.throws(() => lerBaseEstoque(quebrada), /layout/);
});

test('recusa bloco de itens que declara mais itens do que cabem nos bytes', () => {
  const mentiroso = Buffer.concat([
    reg(183, Buffer.concat([Buffer.alloc(20), wide('Empresa')])),
    reg(189, Buffer.concat([u16(0x1b), u32(1), Buffer.alloc(2)])),
    reg(191, Buffer.concat([u16(2), u32(4_000_000_000)])),
    reg(190),
    reg(184),
  ]);
  const zip = Buffer.from(
    zipSync({
      'xl/pivotCache/pivotCacheDefinition2.bin': mentiroso,
      'xl/pivotCache/pivotCacheRecords2.bin': registros([]),
    }),
  );
  // a quantidade declarada não cabe nos bytes: erro de layout na hora, sem travar nem estourar memória
  assert.throws(() => lerBaseEstoque(zip), /layout/);
});

test('recusa definição com colunas obrigatórias e bloco de itens mentiroso', () => {
  const campos = definicao(CAMPOS.slice(1)); // sem Data: não será candidata
  assert.ok(campos.length > 0);
  const completa = Buffer.concat([definicao(CAMPOS.slice(0, 1)), reg(191, Buffer.concat([u16(2), u32(4_000_000_000)])), definicao(CAMPOS.slice(1))]);
  const zip = Buffer.from(
    zipSync({
      'xl/pivotCache/pivotCacheDefinition2.bin': completa,
      'xl/pivotCache/pivotCacheRecords2.bin': registros([]),
    }),
  );
  assert.throws(() => lerBaseEstoque(zip), /layout/);
});
