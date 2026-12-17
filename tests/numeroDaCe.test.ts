import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const a = await import('../server/anomalias.js' as string);
const drive = await import('../server/driveNotas.js' as string);

function banco(ces: string[]) {
  const db = new DatabaseSync(':memory:');
  drive.prepararTabelas(db);
  a.prepararAnomalias(db);
  const nota = db.prepare('INSERT INTO notas_drive (chave, numero, destinatario, atualizado_em) VALUES (?, ?, ?, ?)');
  ces.forEach((ce, i) => {
    nota.run(`CH${i}`, String(1000 + i), `CLIENTE ${i}`, 'x');
    const criada = a.criarAnomalia({ tipo: 'quebra_peso', chave_nf: `CH${i}` }, db);
    a.atualizarAnomalia(criada.id, { ce }, db);
  });
  return db;
}
const EM_2026 = new Date('2026-12-17T12:00:00Z');

test('o próximo número é o maior do ano mais um', () => {
  assert.equal(a.proximaNumeroCe(banco(['1077/26', '1109/26', '98/26']), EM_2026), '1110/26');
});

test('números de outro ano não entram; ano novo começa em 1', () => {
  assert.equal(a.proximaNumeroCe(banco(['1109/25', '2000/25']), EM_2026), '1/26');
  assert.equal(a.proximaNumeroCe(banco([]), EM_2026), '1/26');
});

test('aceita espaços e ignora texto que não é número de CE', () => {
  assert.equal(a.proximaNumeroCe(banco([' 1109 / 26 ', 'sem número', '12/2026']), EM_2026), '1110/26');
});

test('a busca da lista acha a anomalia pelo número da CE, com ou sem o ano', () => {
  const db = banco(['1109/26', '1110/26']);
  assert.deepEqual(a.listarAnomalias({ q: '1109/26' }, db).map((x: { ce: string }) => x.ce), ['1109/26']);
  assert.deepEqual(a.listarAnomalias({ q: '1110' }, db).map((x: { ce: string }) => x.ce), ['1110/26']);
});

test('número de CE lido de e-mail entra no cálculo mesmo sem a NF estar nas notas do Drive', () => {
  const db = banco(['1100/26']);
  const r = a.registrarAnomaliaDeEmail({ nfs: ['999999'], tipo: 'quebra_peso', assumido: true, ce: '1109/26', assunto: 'CE n° 1109/26 NF 999999' }, db);
  assert.deepEqual(r, []);
  assert.equal(a.proximaNumeroCe(db, EM_2026), '1110/26');
});

test('número absurdo ou de resposta da JBS não entra na sequência', () => {
  const db = banco(['1100/26']);
  const base = { nfs: ['999999'], tipo: 'quebra_peso', assumido: true, assunto: 'x' };
  a.registrarAnomaliaDeEmail({ ...base, ce: '99999/26' }, db);
  a.registrarAnomaliaDeEmail({ ...base, ce: '1105/26', soCompletar: true }, db);
  a.registrarAnomaliaDeEmail({ ...base, ce: '1200/25' }, db);
  assert.equal(a.proximaNumeroCe(db, EM_2026), '1101/26');
  a.registrarAnomaliaDeEmail({ ...base, ce: '1120/26' }, db);
  assert.equal(a.proximaNumeroCe(db, EM_2026), '1121/26');
});

test('resposta da JBS completa o número da CE da anomalia existente, sem criar outra', () => {
  const db = banco(['']);
  const r = a.registrarAnomaliaDeEmail({ nfs: ['1000'], tipo: 'quebra_peso', assumido: true, ce: '1109/26', assunto: 'RES: CE n° 1109/26 NF 1000', soCompletar: true }, db);
  assert.equal(r[0].criada, false);
  assert.equal(r[0].anomalia.ce, '1109/26');
  assert.equal(a.listarAnomalias({}, db).length, 1);
});

test('resposta da JBS sem anomalia da NF não cria anomalia', () => {
  const db = banco([]);
  db.prepare('INSERT INTO notas_drive (chave, numero, destinatario, atualizado_em) VALUES (?, ?, ?, ?)').run('CHX', '5555', 'CLIENTE X', 'x');
  assert.deepEqual(a.registrarAnomaliaDeEmail({ nfs: ['5555'], tipo: 'quebra_peso', assumido: true, ce: '1109/26', assunto: 'RES: CE', soCompletar: true }, db), []);
  assert.equal(a.listarAnomalias({}, db).length, 0);
});

test('CE já gravada na anomalia não é trocada pelo e-mail', () => {
  const db = banco(['1050/26']);
  const r = a.registrarAnomaliaDeEmail({ nfs: ['1000'], tipo: 'quebra_peso', assumido: true, ce: '1109/26', assunto: 'RES: CE n° 1109/26 NF 1000', soCompletar: true }, db);
  assert.equal(r[0].anomalia.ce, '1050/26');
});

test('a lista de CEs lidas mostra a anomalia ligada, ou nenhuma quando a NF não achou', () => {
  const db = banco(['1100/26']);
  a.registrarAnomaliaDeEmail({ nfs: ['999999'], tipo: 'quebra_peso', assumido: true, ce: '1109/26', assunto: 'CE n° 1109/26 NF 999999' }, db);
  a.registrarAnomaliaDeEmail({ nfs: ['1000'], tipo: 'quebra_peso', assumido: true, ce: '1100/26', assunto: 'CE n° 1100/26 NF 1000' }, db);
  const lista = a.listarCesLidas(db);
  const por = Object.fromEntries(lista.map((x: { ce: string; anomalias: unknown[] }) => [x.ce, x.anomalias.length]));
  assert.deepEqual(por, { '1109/26': 0, '1100/26': 1 });
});
