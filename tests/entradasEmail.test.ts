import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { REGRAS } from '../server/email/anexosRegras.js';
import { estadoDasEntradas, jaTratada, limitarErro, prepararEntradas, registrarTentativa } from '../server/email/entradasEmail.js';

const banco = () => prepararEntradas(new DatabaseSync(':memory:'));
const dia = (iso: string) => new Date(`${iso}T12:00:00Z`);
const entrada = (extra: Record<string, unknown> = {}) => ({
  tipo: 'precos', chave: 'm1|TABELA.XLSX|10', dataEmail: dia('2026-12-14'), resultado: 'erro', erro: 'arquivo ruim', ...extra,
});

test('erro só deixa de ser tentado na terceira vez', () => {
  const db = banco();
  assert.equal(registrarTentativa(db, entrada()).tentativas, 1);
  assert.equal(jaTratada(db, 'precos', 'm1|TABELA.XLSX|10'), false);
  registrarTentativa(db, entrada());
  assert.equal(jaTratada(db, 'precos', 'm1|TABELA.XLSX|10'), false);
  assert.equal(registrarTentativa(db, entrada()).tentativas, 3);
  assert.equal(jaTratada(db, 'precos', 'm1|TABELA.XLSX|10'), true);
});

test('ok e ignorado já estão tratados na primeira vez', () => {
  const db = banco();
  registrarTentativa(db, entrada({ resultado: 'ok', erro: null }));
  registrarTentativa(db, entrada({ chave: 'm2', resultado: 'ignorado', erro: null }));
  assert.equal(jaTratada(db, 'precos', 'm1|TABELA.XLSX|10'), true);
  assert.equal(jaTratada(db, 'precos', 'm2'), true);
});

test('a mesma chave em outro tipo é outra entrada', () => {
  const db = banco();
  registrarTentativa(db, entrada({ resultado: 'ok', erro: null }));
  assert.equal(jaTratada(db, 'ap', 'm1|TABELA.XLSX|10'), false);
});

test('o estado marca atraso pelo prazo de cada tipo, e atraso quando nunca chegou', () => {
  const db = banco();
  registrarTentativa(db, entrada({ tipo: 'faturamento', chave: 'f1', dataEmail: dia('2026-12-17'), resultado: 'ok', erro: null }), dia('2026-12-17'));
  registrarTentativa(db, entrada({ tipo: 'precos', chave: 'p1', dataEmail: dia('2026-12-17'), resultado: 'ok', erro: null }), dia('2026-12-17'));
  const estado = Object.fromEntries(estadoDasEntradas(db, REGRAS, dia('2026-12-21')).map((l: { tipo: string }) => [l.tipo, l]));
  assert.equal(estado.faturamento.atrasado, true); // 4 dias, prazo 3
  assert.equal(estado.precos.atrasado, false); // 4 dias, prazo 8
  assert.equal(estado.ap.atrasado, true); // nunca chegou
  assert.equal(estado.ap.diasSemChegar, null);
  assert.equal(estado.faturamento.diasSemChegar, 4);
  assert.equal(estado.precos.ultimoOk, '2026-12-17T12:00:00.000Z');
});

test('o estado mostra a última tentativa mesmo quando ela deu erro', () => {
  const db = banco();
  registrarTentativa(db, entrada({ resultado: 'ok', erro: null }), dia('2026-12-14'));
  registrarTentativa(db, entrada({ chave: 'm9', erro: 'planilha sem a coluna Preço' }), dia('2026-12-20'));
  const precos = estadoDasEntradas(db, REGRAS, dia('2026-12-21')).find((l: { tipo: string }) => l.tipo === 'precos');
  assert.equal(precos.resultado, 'erro');
  assert.equal(precos.erro, 'planilha sem a coluna Preço');
  assert.equal(precos.ultimaTentativa, '2026-12-20T12:00:00.000Z');
});

test('erro muito longo é cortado', () => {
  assert.equal(limitarErro('x'.repeat(500)).length, 300);
});
