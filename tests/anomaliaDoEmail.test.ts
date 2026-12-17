import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { classificarEmail, tipoDoAssunto } from '../server/emailsAnomalia.js';

const a = await import('../server/anomalias.js' as string);
const drive = await import('../server/driveNotas.js' as string);

function banco() {
  const db = new DatabaseSync(':memory:');
  drive.prepararTabelas(db);
  a.prepararAnomalias(db);
  const nota = db.prepare(
    `INSERT INTO notas_drive (chave, numero, destinatario, inst_filial, valor, peso_liquido, placa, emissao, atualizado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  nota.run('CH-310072', '310072', 'SUPERSHOW ATACADISTA', '981173', 144116, 7030.05, 'MKP0C54', '2026-11-30', 'x');
  nota.run('CH-321295', '321295', 'AGIL DISTRIBUIDORA', '1546288', 20000, 2006.894, 'RMC8I57', '2026-12-09', 'x');
  return db;
}

test('o tipo sai do assunto; sem palavra-chave é quebra de peso assumida', () => {
  assert.deepEqual(tipoDoAssunto('QUEBRA DE PESO - MARABA 31294'), { tipo: 'quebra_peso', assumido: false });
  assert.deepEqual(tipoDoAssunto('FALTA DE CAIXA NF 1'), { tipo: 'troca_falta_peca', assumido: false });
  assert.deepEqual(tipoDoAssunto('SOBRA DE PEÇA NF 1'), { tipo: 'sobra_peca', assumido: false });
  assert.deepEqual(tipoDoAssunto('ANOMALIA DE ENTREGA NOTA FISCAL 310072'), { tipo: 'quebra_peso', assumido: true });
});

test('aviso da JBS cadastra a anomalia na etapa aviso, com os dados da nota', () => {
  const db = banco();
  const r = a.registrarAnomaliaDeEmail({ nfs: ['31294', '321295'], tipo: 'quebra_peso', assumido: false, ce: null, assunto: 'QUEBRA DE PESO - MARABA 31294/321295' }, db);
  assert.equal(r.length, 1);
  assert.equal(r[0].criada, true);
  assert.equal(r[0].anomalia.nf, '321295');
  assert.equal(r[0].anomalia.cliente, 'AGIL DISTRIBUIDORA');
  assert.equal(r[0].anomalia.etapa, 'aviso');
  assert.match(r[0].anomalia.observacoes, /QUEBRA DE PESO/);
});

test('ler o mesmo aviso de novo não duplica a anomalia', () => {
  const db = banco();
  const entrada = { nfs: ['321295'], tipo: 'quebra_peso', assumido: false, ce: null, assunto: 'QUEBRA DE PESO 321295' };
  a.registrarAnomaliaDeEmail(entrada, db);
  const segunda = a.registrarAnomaliaDeEmail(entrada, db);
  assert.equal(segunda[0].criada, false);
  assert.equal(a.listarAnomalias({}, db).length, 1);
});

test('CE enviada leva a anomalia existente para CE enviada e guarda o número da CE', () => {
  const db = banco();
  a.registrarAnomaliaDeEmail({ nfs: ['310072'], tipo: 'quebra_peso', assumido: false, ce: null, assunto: 'ANOMALIA DE ENTREGA 310072' }, db);
  const r = a.registrarAnomaliaDeEmail({ nfs: ['310072'], tipo: 'quebra_peso', assumido: true, ce: '1109/26', assunto: 'CE n° 1109/26 NF JBS 310072' }, db);
  assert.equal(r[0].criada, false);
  assert.equal(r[0].anomalia.etapa, 'ce_enviada');
  assert.equal(r[0].anomalia.ce, '1109/26');
  assert.equal(a.listarAnomalias({}, db).length, 1);
});

test('CE sem aviso antes cria a anomalia já em CE enviada', () => {
  const db = banco();
  const r = a.registrarAnomaliaDeEmail({ nfs: ['310072'], tipo: 'quebra_peso', assumido: true, ce: '1109/26', assunto: 'CE n° 1109/26 NF JBS 310072' }, db);
  assert.equal(r[0].criada, true);
  assert.equal(r[0].anomalia.etapa, 'ce_enviada');
  assert.match(r[0].anomalia.observacoes, /tipo assumido/i);
});

test('NF que não está nas notas do Drive não cadastra nada', () => {
  const db = banco();
  assert.deepEqual(a.registrarAnomaliaDeEmail({ nfs: ['999999'], tipo: 'quebra_peso', assumido: false, ce: null, assunto: 'x' }, db), []);
  assert.equal(a.listarAnomalias({}, db).length, 0);
});

test('classificarEmail devolve o tipo do assunto', () => {
  const c = classificarEmail({ de: 'paulo@friboi.com.br', assunto: 'RES: QUEBRA DE PESO - MARABA 31294/321295', chave: 'm', recebidaEm: new Date() }, 'x@y.com');
  assert.equal(c?.tipo, 'aviso_jbs');
  assert.deepEqual({ tipoAnomalia: c?.tipoAnomalia, assumido: c?.tipoAssumido }, { tipoAnomalia: 'quebra_peso', assumido: false });
});
