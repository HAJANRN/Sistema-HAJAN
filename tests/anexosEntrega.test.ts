import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { planilhaTitulos } from './fixturaAbatimento.ts';

const { entregarAnexo } = await import('../server/cargas/anexosEntrega.js' as string);
const { importadaEm, prepararAbatimentos } = await import('../server/abatimentos/abatimentos.js' as string);
const { prepararCadastros } = await import('../server/cadastros/cadastros.js' as string);

const linha = { saldo: 10 };
const titulos = () => planilhaTitulos([linha]);
const info = (iso: string) => ({ dataEmail: new Date(iso), nome: 'POSICAO DE TITULO - HAJAN.xlsx' });

test('posição de títulos entra com a data do e-mail', () => {
  const db = new DatabaseSync(':memory:');
  const retorno = entregarAnexo('titulos', titulos(), info('2026-12-18T12:00:00Z'), db);
  assert.equal(retorno.resultado, 'ok');
  assert.equal(importadaEm(prepararAbatimentos(prepararCadastros(db)), 'titulos'), '2026-12-18T12:00:00.000Z');
});

test('o mesmo arquivo com data mais antiga é ignorado, sem apagar o que entrou', () => {
  const db = new DatabaseSync(':memory:');
  entregarAnexo('titulos', titulos(), info('2026-12-18T12:00:00Z'), db);
  const retorno = entregarAnexo('titulos', titulos(), info('2026-12-17T12:00:00Z'), db);
  assert.equal(retorno.resultado, 'ignorado');
  assert.equal(importadaEm(prepararAbatimentos(prepararCadastros(db)), 'titulos'), '2026-12-18T12:00:00.000Z');
});

test('arquivo que não é a planilha do tipo sobe com status 400', () => {
  const db = new DatabaseSync(':memory:');
  assert.throws(() => entregarAnexo('precos', Buffer.from('não sou uma planilha'), info('2026-12-18T12:00:00Z'), db), { status: 400 });
  assert.throws(() => entregarAnexo('faturamento', Buffer.from('não sou uma planilha'), info('2026-12-18T12:00:00Z'), db), { status: 400 });
});

test('tipo desconhecido é recusado', () => {
  assert.throws(() => entregarAnexo('outro', Buffer.alloc(1), info('2026-12-18T12:00:00Z'), new DatabaseSync(':memory:')), /tipo/);
});
