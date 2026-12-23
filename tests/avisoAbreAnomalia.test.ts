import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acharAnomalia, anomaliaDoAviso } from '../src/notificacoes/anomalia.ts';

const lista = [
  { id: 1, nf: '118926', ce: '1112/26' },
  { id: 2, nf: '000233724', ce: null },
];

test('acha a anomalia pela NF escrita no aviso da JBS', () => {
  const alvo = anomaliaDoAviso({
    titulo: 'JBS avisou uma anomalia',
    mensagem: 'ANOMALIA GYN LOJA UM\nNF 233.724\nCadastrada em Anomalias: NF 233724',
  });
  assert.equal(acharAnomalia(lista, alvo)?.id, 2);
});

test('acha pela NF do título e, sem NF, pelo número da CE', () => {
  assert.equal(acharAnomalia(lista, anomaliaDoAviso({ titulo: 'Anomalia criada: NF 118926', mensagem: 'LOJA' }))?.id, 1);
  assert.equal(acharAnomalia(lista, anomaliaDoAviso({ titulo: 'JBS respondeu a CE 1112/26', mensagem: '' }))?.id, 1);
});

test('sem NF nem CE no aviso, ou sem anomalia cadastrada, não abre nenhuma', () => {
  assert.equal(anomaliaDoAviso({ titulo: 'JBS avisou uma anomalia', mensagem: 'ANOMALIA 23/12' }), null);
  const outra = anomaliaDoAviso({ titulo: 'JBS avisou uma anomalia', mensagem: 'NF 999999\nAinda não cadastrada em Anomalias' });
  assert.equal(acharAnomalia(lista, outra), undefined);
});
