import assert from 'node:assert/strict';
import { test } from 'node:test';

const { anexosDe } = await import('../server/email/gmailImap.js' as string);

const arvore = {
  type: 'multipart/mixed',
  childNodes: [
    { part: '1', type: 'text/plain', size: 120 },
    { part: '2', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 48_000, disposition: 'attachment', dispositionParameters: { filename: 'TABELA 14 a 18.12.xlsx' } },
    {
      part: '3',
      type: 'multipart/alternative',
      childNodes: [{ part: '3.1', type: 'application/pdf', size: 900, disposition: 'attachment', parameters: { name: 'nota.pdf' } }],
    },
  ],
};

test('lista só os anexos, com parte, nome e tamanho', () => {
  assert.deepEqual(anexosDe(arvore), [
    { parte: '2', nome: 'TABELA 14 a 18.12.xlsx', tamanho: 48_000 },
    { parte: '3.1', nome: 'nota.pdf', tamanho: 900 },
  ]);
});

test('e-mail só com texto não tem anexo, e árvore vazia também não', () => {
  assert.deepEqual(anexosDe({ part: '1', type: 'text/plain', size: 10 }), []);
  assert.deepEqual(anexosDe(null), []);
  assert.deepEqual(anexosDe(undefined), []);
});

test('imagem embutida no corpo (sem nome de arquivo) não conta como anexo', () => {
  assert.deepEqual(anexosDe({ type: 'multipart/related', childNodes: [{ part: '2', type: 'image/png', size: 5, disposition: 'inline' }] }), []);
});
