import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import vm from 'node:vm';
import { atualizar, criar, listar, obter, prepararCadastros } from '../server/cadastros/cadastros.js';

test('unidade guarda vários e-mails, sem repetir, e é achada por eles', () => {
  const db = new DatabaseSync(':memory:');
  prepararCadastros(db);
  const { id } = criar('unidades', { sigla: 'AAA', nome: 'PLANTA EXEMPLO' }, db);
  atualizar('unidades', id, { emails: ' Faturamento.AAA@exemplo.test, expedicao@exemplo.test;\nfaturamento.aaa@exemplo.test ' }, db);
  assert.equal(obter('unidades', id, db).emails, 'faturamento.aaa@exemplo.test; expedicao@exemplo.test');
  assert.equal(listar('unidades', { busca: 'expedicao@' }, db).total, 1);
  assert.throws(() => atualizar('unidades', id, { emails: 'certo@exemplo.test; errado@' }, db), /e-mail inválido: errado@/);
  atualizar('unidades', id, { emails: '' }, db);
  assert.equal(obter('unidades', id, db).emails, null);
});

const contexto: Record<string, any> = {};
vm.createContext(contexto);
vm.runInContext(fs.readFileSync(new URL('../scripts/apps-script/emails-das-unidades.gs', import.meta.url), 'utf8'), contexto);
const UNIDADES = [['ANF', 'ANDRADINA'], ['NAD', 'NOVA ANDRADINA'], ['MRB', 'MARABÁ']];
const naTela = <T>(valor: T): T => JSON.parse(JSON.stringify(valor));

test('lê nome e endereço do cabeçalho, inclusive com vírgula no nome', () => {
  assert.deepEqual(naTela(contexto.enderecos('"Silva, Ana" <Ana@x.test>, solto@x.test')), [
    { email: 'ana@x.test', nome: 'Silva, Ana' },
    { email: 'solto@x.test', nome: '' },
  ]);
});

test('diz se achou a unidade no endereço ou só no nome do contato; o nome mais longo vence', () => {
  const achar = (email: string, nome: string) => naTela(contexto.unidadeNoContato(email, nome, UNIDADES));
  assert.deepEqual(achar('faturamento.mrb@x.test', ''), { sigla: 'MRB', como: 'pelo endereço' });
  assert.deepEqual(achar('pcp.novaandradina@x.test', ''), { sigla: 'NAD', como: 'pelo endereço' });
  assert.deepEqual(achar('expedicao@x.test', 'Expedição Marabá'), { sigla: 'MRB', como: 'pelo nome do contato' });
  assert.deepEqual(achar('joao@x.test', 'João'), { sigla: '', como: '' });
});

test('duas unidades com o mesmo nome só se distinguem pela sigla', () => {
  const gemeas = [['CGR', 'CAMPO GRANDE'], ['CPG', 'CAMPO GRANDE']];
  assert.equal(contexto.unidadeNoContato('expedicao@x.test', 'Campo Grande', gemeas).sigla, '');
  assert.equal(contexto.unidadeNoContato('expedicao.cpg@x.test', 'Campo Grande', gemeas).sigla, 'CPG');
  assert.deepEqual(naTela(contexto.unidadesNoAssunto('Carga Campo Grande', gemeas)), []);
});

test('no assunto só vale sigla em maiúsculas ou o nome da unidade', () => {
  assert.deepEqual(naTela(contexto.unidadesNoAssunto('Embarque MRB 27.11', UNIDADES)), ['MRB']);
  assert.deepEqual(naTela(contexto.unidadesNoAssunto('Carga de Nova Andradina', UNIDADES)), ['NAD']);
  assert.deepEqual(naTela(contexto.unidadesNoAssunto('reunião de segunda', UNIDADES)), []);
});

test('sugere pelo contato; pelo assunto só quando uma unidade domina', () => {
  const doContato = { sigla: 'MRB', como: 'pelo nome do contato' };
  assert.deepEqual(naTela(contexto.sugerir({ contato: doContato, assuntos: {} })), doContato);
  assert.deepEqual(naTela(contexto.sugerir({ contato: null, assuntos: { NAD: 5, MRB: 1 } })), { sigla: 'NAD', como: 'pelo assunto (5 de 6)' });
  assert.deepEqual(naTela(contexto.sugerir({ contato: null, assuntos: { NAD: 3, MRB: 3 } })), { sigla: '', como: '' });
});
