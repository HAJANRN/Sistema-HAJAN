import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { unidadeDoPedido } from '../src/cargas/dadosFaturamento.ts';

const { iniciarCadastros, prepararCadastros } = await import('../server/cadastros/cadastros.js' as string);
const { semearDestinatarios } = await import('../server/cadastros/destinatariosFaturamento.js' as string);

const banco = () => {
  const db = new DatabaseSync(':memory:');
  prepararCadastros(db);
  db.prepare("INSERT INTO cad_unidades (sigla, nome, emails, criado_em, atualizado_em) VALUES ('RED', 'Redenção', 'atraso@exemplo.com', '2026-01-01', '2026-01-01')").run();
  return db;
};
const red = (db: InstanceType<typeof DatabaseSync>) =>
  db.prepare("SELECT * FROM cad_unidades WHERE sigla = 'RED'").get() as Record<string, unknown>;

test('preenche os destinatários do faturamento, com a Hajan em cópia, sem mexer nos outros e-mails', () => {
  const db = banco();

  semearDestinatarios(db);

  const unidade = red(db);
  assert.equal(unidade.emails, 'atraso@exemplo.com');
  assert.match(String(unidade.emails_faturamento), /faturamento\.red@friboi\.com\.br/);
  for (const conta of ['hajan.rn', 'hajan.rn.equipe', 'hajan.rn.logistica', 'hajan.rn.logistica2']) {
    assert.ok(String(unidade.copia_faturamento).split('; ').includes(`${conta}@gmail.com`), conta);
  }
});

test('o que a pessoa apagar no cadastro não volta na próxima partida', () => {
  const db = banco();
  semearDestinatarios(db);
  db.prepare('UPDATE cad_unidades SET copia_faturamento = NULL').run();

  semearDestinatarios(db);

  assert.equal(red(db).copia_faturamento, null);
});

test('o e-mail dos dados usa os campos do faturamento e, sem eles, o e-mail da unidade', () => {
  const com = [{ sigla: 'RED', emails: 'a@x.com', emails_faturamento: 'f@x.com', copia_faturamento: 'c@x.com' }];
  assert.deepEqual(unidadeDoPedido(com, 'RED'), { sigla: 'RED', emails: 'f@x.com', copia: 'c@x.com' });
  assert.deepEqual(unidadeDoPedido([{ sigla: 'RED', emails: 'a@x.com' }], 'RED'), { sigla: 'RED', emails: 'a@x.com', copia: '' });
});

test('a partida preenche os destinatários mesmo se a carga dos dados existentes falhar', () => {
  const db = banco();
  const falha = () => {
    throw new Error('fonte quebrada');
  };

  iniciarCadastros({ log: () => {}, db, importar: falha });

  assert.match(String(red(db).emails_faturamento), /faturamento\.red/);
});
