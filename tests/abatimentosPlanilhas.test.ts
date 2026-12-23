import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zipSync } from 'fflate';
import { planilhaAp, planilhaRa, planilhaTitulos } from './fixturaAbatimento.ts';

const { lerPlanilha } = await import('../server/abatimentos/abatimentosPlanilhas.js' as string);

test('AP: lê pelo grupo e nome, em centavos, e descarta outro representante', () => {
  const { linhas, descartadas } = lerPlanilha(planilhaAp([
    { titulo: '0100000001-001', saldo: 100.00, ocorrencia: 'Ocor.:1000001 | Data: 01/12/2026 | R$ 100,00 | NFD: 11111' },
    { titulo: '0100000009-001', representante: 999 },
  ]), 'ap');
  assert.equal(linhas.length, 1);
  assert.equal(descartadas, 1);
  assert.deepEqual([linhas[0].saldo, linhas[0].assinada, linhas[0].nfd, linhas[0].ocorrencia, linhas[0].lancamento], [10000, true, '11111', '1000001', '2026-12-01']);
});

test('AP: tira a nota de origem do documento', () => {
  const [ap] = lerPlanilha(planilhaAp([{ documento: ' NFF 1/007136 3279933/5144-1' }]), 'ap').linhas;
  assert.equal(ap.nf, '7136');
});

test('posição: nota sem zeros à esquerda, data do serial e boleto marcado', () => {
  const [t] = lerPlanilha(planilhaTitulos([{ documento: '012345', saldo: 5000 }]), 'titulos').linhas;
  assert.deepEqual([t.nf, t.vencimento, t.saldo, t.boleto, t.grupo, t.loja], ['12345', '2026-12-22', 500000, true, '900', '500']);
});

test('RA: só a HAJAN, sem o traço no lugar do número', () => {
  const { linhas, descartadas } = lerPlanilha(planilhaRa([{}, { representante: 'OUTRO (42)' }]), 'ra');
  assert.equal(descartadas, 1);
  assert.deepEqual([linhas[0].ra, linhas[0].valor, linhas[0].dias, linhas[0].situacao], ['', 1050, 3, 'NFD sem Processo']);
});

test('planilha no lugar errado é recusada', () => {
  assert.throws(() => lerPlanilha(planilhaAp([{}]), 'titulos'), { status: 400, message: /APs/ });
  assert.throws(() => lerPlanilha(planilhaTitulos([{}]), 'ap'), { status: 400, message: /posição/i });
});

test('sem linha da HAJAN é recusada', () => {
  assert.throws(() => lerPlanilha(planilhaAp([{ representante: 999 }]), 'ap'), { status: 400, message: /1677169/ });
});

test('coluna que falta é nomeada', () => {
  assert.throws(() => lerPlanilha(planilhaAp([{}], { sem: 'Valores/Saldo' }), 'ap'), { status: 400, message: /Valores\/Saldo/ });
});

test('arquivo pequeno que expande demais é recusado antes de ser lido', () => {
  const bomba = Buffer.from(zipSync({ 'xl/worksheets/sheet1.xml': new Uint8Array(160 * 1024 * 1024) }));
  assert.ok(bomba.length < 1024 * 1024);
  assert.throws(() => lerPlanilha(bomba, 'ap'), { status: 400, message: /grande demais/ });
});

/** Troca o tamanho declarado (cabeçalho local e diretório central) por um número pequeno. */
function mentirTamanho(zip: Buffer): Buffer {
  const falso = Buffer.from(zip);
  falso.writeUInt32LE(100, 22);
  falso.writeUInt32LE(100, falso.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 24);
  return falso;
}

test('tamanho declarado falso não passa pela trava', () => {
  const bomba = mentirTamanho(Buffer.from(zipSync({ 'xl/worksheets/sheet1.xml': new Uint8Array(160 * 1024 * 1024) })));
  assert.throws(() => lerPlanilha(bomba, 'ap'), { status: 400, message: /grande demais/ });
});
