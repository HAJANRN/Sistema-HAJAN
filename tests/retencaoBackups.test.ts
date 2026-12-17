import assert from 'node:assert/strict';
import { test } from 'node:test';

const { backupsParaApagar, backupRecente, momentoDoBackup } = await import('../server/retencaoBackups.js' as string);
const n = (dia: string, hora: string, sufixo = 'aaaaaa') => `hajan-2026-12-${dia}T${hora}-00-000Z-${sufixo}.db`;

test('a rajada de 17/12 vira 3 recentes + o último do dia anterior; a cópia manual fica', () => {
  const rajada = ['56-30', '56-36', '56-45', '56-54', '56-58', '57-04', '00-42'].map((h, i) => `hajan-2026-12-17T16-${h.replace('-', '-')}-000Z-0${i}.db`.replace('T16-00-42', 'T17-00-42'));
  const dia16 = [n('16', '17-05', 'b1'), n('16', '17-06', 'b2')];
  const manual = 'hajan-railway-antes-2026-12-03.db';
  const apagar = backupsParaApagar([...rajada, ...dia16, manual]);
  assert.ok(!apagar.includes(manual));
  assert.ok(!apagar.includes(dia16[1]), 'o último de 16/12 fica');
  assert.ok(apagar.includes(dia16[0]));
  assert.equal(apagar.length, rajada.length - 3 + 1);
});

test('guarda um por dia nos últimos 7 dias com backup e apaga os mais velhos', () => {
  const nomes = ['01', '02', '03', '04', '05', '06', '07', '08', '09'].map((d) => n(d, '10-00'));
  const apagar = backupsParaApagar(nomes);
  assert.deepEqual(apagar.sort(), [n('01', '10-00'), n('02', '10-00')]);
});

test('reaproveita só o backup de menos de 3 minutos', () => {
  const nomes = [n('17', '17-00')];
  const agora = (min: number) => new Date(`2026-12-17T17:${String(min).padStart(2, '0')}:00.000Z`);
  assert.equal(backupRecente(nomes, agora(2)), nomes[0]);
  assert.equal(backupRecente(nomes, agora(3)), null);
  assert.equal(backupRecente(['hajan-railway-antes-2026-12-03.db'], agora(1)), null);
  assert.equal(momentoDoBackup('qualquer.db'), null);
});
