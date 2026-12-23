import test from 'node:test';
import assert from 'node:assert/strict';
import { camposFaltando, montarFila } from '../src/anomalias/fila.ts';
import type { Anomalia, EtapaAnomalia } from '../src/anomalias/regras.ts';

const AGORA = new Date('2026-12-22T12:00:00Z');
const anomalia = (id: number, etapa: EtapaAnomalia, desde: string) =>
  ({ id, etapa, datas: etapa === 'cancelada' ? {} : { [etapa]: `${desde}T12:00:00Z` }, vencimento_titulo: '' }) as unknown as Anomalia;
const LISTA = [
  anomalia(1, 'aviso', '2026-12-21'),
  anomalia(2, 'aviso', '2026-12-10'),
  anomalia(3, 'ce_enviada', '2026-12-01'),
  anomalia(4, 'encerrada', '2026-11-01'),
  anomalia(5, 'cancelada', '2026-11-01'),
];
const PRAZOS = { aviso: 48 };

test('conta por etapa e quantas estão atrasadas', () => {
  const { porEtapa, emAndamento, atrasadas } = montarFila(LISTA, { etapa: '', soAtrasadas: false }, PRAZOS, AGORA);
  assert.equal(porEtapa.aviso, 2);
  assert.equal(porEtapa.ce_enviada, 1);
  assert.equal(porEtapa.encerrada, 1);
  assert.equal(porEtapa.cancelada, 1);
  assert.equal(emAndamento, 3);
  assert.equal(atrasadas, 1);
});

test('sem filtro mostra só o que está em andamento, atrasadas e paradas há mais tempo primeiro', () => {
  const { linhas } = montarFila(LISTA, { etapa: '', soAtrasadas: false }, PRAZOS, AGORA);
  assert.deepEqual(linhas.map((a) => a.id), [2, 3, 1]);
});

test('filtra pela etapa escolhida ou só pelas atrasadas', () => {
  assert.deepEqual(montarFila(LISTA, { etapa: 'encerrada', soAtrasadas: false }, PRAZOS, AGORA).linhas.map((a) => a.id), [4]);
  assert.deepEqual(montarFila(LISTA, { etapa: '', soAtrasadas: true }, PRAZOS, AGORA).linhas.map((a) => a.id), [2]);
});

test('buscando, encontra também o que já foi encerrado ou cancelado', () => {
  const { linhas } = montarFila(LISTA, { etapa: '', soAtrasadas: false, buscando: true }, PRAZOS, AGORA);
  assert.deepEqual(linhas.map((a) => a.id).sort(), [1, 2, 3, 4, 5]);
});

test('lista o que ainda está vazio até a etapa atual', () => {
  const vazio = { ce: '', vencimento_titulo: '', ra: '', ap: '' };
  assert.deepEqual(camposFaltando('aviso', vazio), ['ce']);
  assert.deepEqual(camposFaltando('ce_enviada', { ...vazio, ce: '12/26' }), ['ra']);
  assert.deepEqual(camposFaltando('ap_recebida', { ...vazio, ce: '12/26', ra: '1', ap: '2' }), ['vencimento_titulo']);
  assert.deepEqual(camposFaltando('encerrada', vazio), []);
  assert.deepEqual(camposFaltando('cancelada', vazio), []);
});
