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
