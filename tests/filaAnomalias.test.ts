import test from 'node:test';
import assert from 'node:assert/strict';
import { camposFaltando, montarFila, ordenarFila } from '../src/anomalias/fila.ts';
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

test('ordena por cliente, NF, CE, valor ou vencimento, com o vazio sempre no fim', () => {
  const a = (id: number, cliente: string, nf: string, ce: string, valor: number | null, venc: string) =>
    ({ id, cliente, nf, ce, valor_faturado: valor, vencimento_titulo: venc });
  const linhas = [
    a(1, 'Beta', '900', '2/27', 10, '2026-12-30'),
    a(2, 'alfa', '1000', '1130/26', null, ''),
    a(3, 'Gama', '80', '', 50, '2026-12-01'),
    a(4, 'Álamo', '950', '99/26', 30, ''),
  ] as never[];
  const ids = (campo: Parameters<typeof ordenarFila>[1]['campo'], inverso = false) =>
    ordenarFila(linhas, { campo, inverso }).map((x: { id: number }) => x.id);
  assert.deepEqual(ids('parada'), [1, 2, 3, 4]);
  assert.deepEqual(ids('parada', true), [4, 3, 2, 1]);
  assert.deepEqual(ids('cliente'), [4, 2, 1, 3]);
  assert.deepEqual(ids('nf'), [2, 4, 1, 3]);
  assert.deepEqual(ids('ce'), [1, 2, 4, 3]);
  assert.deepEqual(ids('valor'), [3, 4, 1, 2]);
  assert.deepEqual(ids('vencimento'), [3, 1, 2, 4]);
  assert.deepEqual(ids('valor', true), [1, 4, 3, 2]);
});
