import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const a = await import('../server/anomalias/anomalias.js' as string);
const drive = await import('../server/faturamento/driveNotas.js' as string);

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

const QUADRO = {
  placa: 'RQE4C92', motorista: 'JOÃO ALEX ZARDO', transportadora: 'SANTOS E GARCIA TRANSPORTES',
  itens: [
    { produto: 'TRASEIRO SERROTE', quebra_kg: 3.8, faturado_kg: 679.2, percentual: 0.6 },
    { produto: 'DIANTEIRO COM CUPIM', quebra_kg: 2.95, faturado_kg: 427.8, percentual: 0.7 },
  ],
  total: { quebra_kg: 6.8, faturado_kg: 1107, percentual: 0.6 },
};
const ENTRADA = { nfs: ['1000'], tipo: 'quebra_peso', assumido: false, ce: null, assunto: 'QUEBRA DE PESO 1000' };

test('quadro do e-mail preenche quebra, produtos e transporte da anomalia criada', () => {
  const db = banco([]);
  db.prepare('INSERT INTO notas_drive (chave, numero, destinatario, atualizado_em) VALUES (?, ?, ?, ?)').run('CHQ', '1000', 'CLIENTE Q', 'x');
  const [{ anomalia }] = a.registrarAnomaliaDeEmail({ ...ENTRADA, quadro: QUADRO }, db);
  assert.equal(anomalia.peso_faltante, 6.8);
  assert.deepEqual(anomalia.itens_ce.map((i: { produto: string; quebra_kg: number; faturado_kg: number }) => [i.produto, i.quebra_kg, i.faturado_kg]), [
    ['TRASEIRO SERROTE', 3.8, 679.2],
    ['DIANTEIRO COM CUPIM', 2.95, 427.8],
  ]);
  assert.equal(anomalia.motorista, 'JOÃO ALEX ZARDO');
  assert.equal(anomalia.transportadora, 'SANTOS E GARCIA TRANSPORTES');
  assert.match(anomalia.observacoes, /6,8 kg de 1\.107 kg \(0,6%\)/);
});

test('quadro só completa campos vazios e nunca sobrescreve o que já foi digitado', () => {
  const db = banco(['']);
  a.atualizarAnomalia(1, { peso_faltante: 9, motorista: 'FULANO', itens_ce: [{ produto: 'X', faturado_kg: 1, quebra_kg: 1, preco: 2 }] }, db);
  const [{ anomalia }] = a.registrarAnomaliaDeEmail({ ...ENTRADA, quadro: QUADRO }, db);
  assert.equal(anomalia.peso_faltante, 9);
  assert.equal(anomalia.motorista, 'FULANO');
  assert.equal(anomalia.itens_ce.length, 1);
  assert.equal(anomalia.transportadora, 'SANTOS E GARCIA TRANSPORTES');
});

test('e-mail com duas NFs não aplica o quadro (a quebra seria de qual NF?)', () => {
  const db = banco(['', '']);
  const r = a.registrarAnomaliaDeEmail({ ...ENTRADA, nfs: ['1000', '1001'], quadro: QUADRO }, db);
  assert.ok(r.every((x: { anomalia: { peso_faltante: number | null } }) => x.anomalia.peso_faltante === null));
});

test('sem total no quadro, a quebra é a soma dos itens', () => {
  const db = banco(['']);
  const [{ anomalia }] = a.registrarAnomaliaDeEmail({ ...ENTRADA, quadro: { ...QUADRO, total: null } }, db);
  assert.equal(anomalia.peso_faltante, 6.75);
});

test('a CE lida guarda o motivo de não ter virado anomalia, e o motivo some quando vira', () => {
  const db = banco(['1100/26']);
  const entrada = { tipo: 'quebra_peso', assumido: false, assunto: 'CE n° 1111/26 NF 777777', ce: '1111/26' };
  a.registrarAnomaliaDeEmail({ ...entrada, nfs: ['777777'] }, db);
  const antes = a.listarCesLidas(db).find((x: { ce: string }) => x.ce === '1111/26');
  assert.match(antes.motivo, /NF 777777 não está nas notas do Drive/);
  db.prepare('INSERT INTO notas_drive (chave, numero, destinatario, atualizado_em) VALUES (?, ?, ?, ?)').run('CH777', '777777', 'CLIENTE 7', 'x');
  a.registrarAnomaliaDeEmail({ ...entrada, nfs: ['777777'] }, db);
  const depois = a.listarCesLidas(db).find((x: { ce: string }) => x.ce === '1111/26');
  assert.equal(depois.motivo, '');
  assert.equal(depois.anomalias.length, 1);
});

test('motivo também para NF com várias anomalias e para anomalia já encerrada', () => {
  const db = banco(['', '']);
  db.prepare("UPDATE anomalias SET nf = '5000', tipo = 'quebra_peso'").run();
  db.prepare("UPDATE notas_drive SET numero = '5000' WHERE chave = 'CH0'").run();
  a.registrarAnomaliaDeEmail({ nfs: ['5000'], tipo: 'quebra_peso', assumido: true, ce: '1105/26', assunto: 'x' }, db);
  assert.match(a.listarCesLidas(db)[0].motivo, /mais de uma anomalia/);
});
