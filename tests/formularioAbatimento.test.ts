import assert from 'node:assert/strict';
import { test } from 'node:test';
import XLSX from 'xlsx';

const { montarFormulario, nomeDoFormulario } = await import('../server/abatimentos/formularioAbatimento.js' as string);

const ap = (n: number) => ({ titulo: `010000000${n}-001`, nfd: `1111${n}`, ocorrencia: `100000${n}`, lancamento: '2026-12-01', valor: n === 1 ? 10000 : 20000 });
const dados = (quantas = 2) => ({
  solicitadoEm: '2026-12-16',
  cliente: { nome: 'CLIENTE <&> FICTICIO', cnpj: '00000000000100', codigo: '500' },
  titulo: { titulo: '0200000001-001', nf: '12345', vencimento: '2026-12-22', saldo: 500000 },
  aps: Array.from({ length: quantas }, (_, i) => ap(i + 1)),
  solicitante: 'Pessoa de Teste',
});

function abrir(bytes: Uint8Array) {
  const aba = XLSX.read(bytes, { type: 'array', cellFormula: true }).Sheets.Abatimento;
  const celulas = Object.entries(aba).filter(([ref]) => !ref.startsWith('!')) as [string, XLSX.CellObject][];
  return { aba, textos: celulas.map(([, c]) => String(c.v)), formulas: celulas.map(([, c]) => c.f).filter(Boolean) };
}

test('leva cliente, boleto e créditos, e calcula o novo valor', () => {
  const { textos, formulas } = abrir(montarFormulario(dados()));
  for (const esperado of ['CLIENTE <&> FICTICIO', '00.000.000/0001-00', '12345', '0100000001-001', '11112', 'Solicitante: Pessoa de Teste']) {
    assert.ok(textos.includes(esperado), esperado);
  }
  assert.ok(formulas.includes('SUM(F15:F19)'));
  assert.ok(textos.includes('4700'));
});

test('a tabela cresce com os créditos', () => {
  const { textos, formulas } = abrir(montarFormulario(dados(8)));
  assert.ok(textos.includes('0100000008-001'));
  assert.ok(formulas.includes('SUM(F15:F22)'));
});

test('nome do arquivo sem caracteres proibidos', () => {
  const nome = nomeDoFormulario({ ...dados(), cliente: { nome: 'A/B: C', cnpj: '', codigo: '1' } });
  assert.equal(nome, 'Formulario Abatimento NF JBS 12345 Vcto 22dez2026 A B C.xlsx');
});
