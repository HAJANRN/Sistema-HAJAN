import assert from 'node:assert/strict';
import { test } from 'node:test';
import { separarAvisos } from '../src/emissor/avisos.ts';

test('instrução ignorada por categoria vira etiqueta; o resto continua como aviso', () => {
  const r = separarAvisos([
    'Instrução 26631503 (1547836) ignorada: categoria PÇS fora da automação de caixaria.',
    'Escala(s) 1 não estão no PDF; confira se falta alguma entrega.',
  ]);

  assert.deepEqual(r.ignoradas, [{ instrucao: '26631503', instFilial: '1547836', categoria: 'PÇS' }]);
  assert.deepEqual(r.outros, ['Escala(s) 1 não estão no PDF; confira se falta alguma entrega.']);
});
