import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const a = await import('../server/anomalias/anomalias.js' as string);
const drive = await import('../server/faturamento/driveNotas.js' as string);

function banco() {
  const db = new DatabaseSync(':memory:');
  drive.prepararTabelas(db);
  a.prepararAnomalias(db);
  db.prepare(
    `INSERT INTO notas_drive (chave, numero, destinatario, inst_filial, valor, peso_liquido, placa, emissao, atualizado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run('CH-310072', '310072', 'SUPERSHOW ATACADISTA', '981173', 144116, 7030.05, 'MKP0C54', '2026-10-30', 'x');
  return db;
}
const CE = { nfs: ['310072'], tipo: 'quebra_peso', assumido: false, ce: '12/26', assunto: 'CE 12/26 QUEBRA DE PESO 310072' };

test('CE lida de e-mail antigo grava as datas da criação e da CE com a data do e-mail', () => {
  const db = banco();
  const [r] = a.registrarAnomaliaDeEmail({ ...CE, em: '2026-11-03T14:00:00.000Z' }, db);
  assert.equal(r.anomalia.etapa, 'ce_enviada');
  assert.equal(r.anomalia.datas.aviso, '2026-11-03T14:00:00.000Z');
  assert.equal(r.anomalia.datas.ce_enviada, '2026-11-03T14:00:00.000Z');
});

test('sem data do e-mail continua usando o momento da leitura', () => {
  const db = banco();
  const [r] = a.registrarAnomaliaDeEmail(CE, db);
  assert.ok(Date.now() - Date.parse(r.anomalia.datas.ce_enviada) < 60_000);
});

const linhaRa = { nfd: '555', nfOrigem: '310072', ra: '3471112', cliente: 'X', valor: 1, situacao: '', dias: 0 };
const linhaAp = { titulo: '0001-1', nf: '310072', nfd: '555', ocorrencia: '999', lancamento: '2026-11-20', saldo: 5 };

test('RA da planilha leva a anomalia em CE enviada para RA recebida e grava o número', () => {
  const db = banco();
  a.registrarAnomaliaDeEmail({ ...CE, em: '2026-11-03T14:00:00.000Z' }, db);
  const r = a.aplicarRaEAp({ ra: [linhaRa], ap: [] }, db);
  assert.equal(r.avancadas, 1);
  const [x] = a.listarAnomalias({}, db);
  assert.equal(x.etapa, 'ra_recebida');
  assert.equal(x.ra, '3471112');
});

test('AP da planilha leva até AP recebida com a data do lançamento e grava a NF de devolução', () => {
  const db = banco();
  a.registrarAnomaliaDeEmail({ ...CE, em: '2026-11-03T14:00:00.000Z' }, db);
  a.aplicarRaEAp({ ra: [linhaRa], ap: [linhaAp] }, db);
  const [x] = a.listarAnomalias({}, db);
  assert.equal(x.etapa, 'ap_recebida');
  assert.equal(x.nf_devolucao, '555');
  assert.match(x.datas.ap_recebida, /^2026-11-20/);
});

test('anomalia em Aviso (sem CE) e anomalia já adiante não são mexidas', () => {
  const db = banco();
  a.registrarAnomaliaDeEmail({ ...CE, ce: null, em: '2026-11-03T14:00:00.000Z' }, db);
  assert.equal(a.aplicarRaEAp({ ra: [linhaRa], ap: [linhaAp] }, db).avancadas, 0);
  assert.equal(a.listarAnomalias({}, db)[0].etapa, 'aviso');
});

test('rodar de novo com as mesmas planilhas não muda nada', () => {
  const db = banco();
  a.registrarAnomaliaDeEmail({ ...CE, em: '2026-11-03T14:00:00.000Z' }, db);
  a.aplicarRaEAp({ ra: [linhaRa], ap: [linhaAp] }, db);
  assert.equal(a.aplicarRaEAp({ ra: [linhaRa], ap: [linhaAp] }, db).avancadas, 0);
});

test('a data de criação não vem da entrada (a rota aceita o corpo do usuário)', () => {
  const db = banco();
  const x = a.criarAnomalia({ tipo: 'quebra_peso', chave_nf: 'CH-310072', em: '2020-01-01T00:00:00Z' }, db);
  assert.ok(Date.now() - Date.parse(x.datas.aviso) < 60_000);
});

test('as datas das etapas nunca ficam fora de ordem, nem com RA e AP juntos', () => {
  const db = banco();
  a.registrarAnomaliaDeEmail({ ...CE, em: '2026-11-03T14:00:00.000Z' }, db);
  a.aplicarRaEAp({ ra: [linhaRa], ap: [linhaAp] }, db);
  const d = a.listarAnomalias({}, db)[0].datas;
  assert.ok(d.aviso <= d.ce_enviada && d.ce_enviada <= d.ra_recebida && d.ra_recebida <= d.ap_recebida, JSON.stringify(d));
  assert.match(d.ra_recebida, /^2026-11-20/);
});

test('CE antiga numa anomalia criada depois não grava a CE antes do aviso', () => {
  const db = banco();
  a.registrarAnomaliaDeEmail({ ...CE, ce: null }, db); // nasce agora, em Aviso
  const [r] = a.registrarAnomaliaDeEmail({ ...CE, em: '2020-01-01T00:00:00Z' }, db);
  assert.ok(r.anomalia.datas.ce_enviada >= r.anomalia.datas.aviso);
});
