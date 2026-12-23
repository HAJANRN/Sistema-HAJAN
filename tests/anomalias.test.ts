import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { ETAPAS, proximaEtapa, TIPOS } from '../src/anomalias/regras.ts';

const a = await import('../server/anomalias/anomalias.js' as string);
const drive = await import('../server/faturamento/driveNotas.js' as string);

const CHAVE = '35000000000000000000550010000000011000000011';

/** Banco em memória com uma nota fictícia. */
function banco() {
  const db = new DatabaseSync(':memory:');
  drive.prepararTabelas(db);
  a.prepararAnomalias(db);
  db.prepare(
    `INSERT INTO notas_drive (chave, numero, destinatario, inst_filial, valor, peso_liquido, placa, emissao, atualizado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(CHAVE, '1001', 'CLIENTE TESTE LTDA', 'PLANTA X', 5000, 1000, 'ABC1D23', '2026-12-01', '2026-12-01T00:00:00Z');
  return db;
}

/** Outra nota fictícia no banco; devolve a chave. */
function outraNota(db: DatabaseSync, numero: string, cliente: string) {
  const chave = `CHAVE-${numero}`;
  db.prepare('INSERT INTO notas_drive (chave, numero, destinatario, atualizado_em) VALUES (?, ?, ?, ?)').run(chave, numero, cliente, 'x');
  return chave;
}

const entradaMinima = (extra = {}) => ({ tipo: 'quebra_peso', chave_nf: CHAVE, ...extra });

function statusDe(fn: () => unknown): number | undefined {
  try {
    fn();
  } catch (e) {
    return (e as { status?: number }).status;
  }
  return undefined;
}

test('constantes do servidor iguais às de src/anomalias/regras.ts', () => {
  assert.deepEqual(a.ETAPAS, ETAPAS);
  assert.deepEqual(a.TIPOS, TIPOS);
  for (const e of [...ETAPAS, 'cancelada']) assert.equal(a.proximaEtapa(e), proximaEtapa(e as never));
});

test('cria a partir de NF existente e herda dados da nota', () => {
  const db = banco();
  const r = a.criarAnomalia({ tipo: 'quebra_peso', chave_nf: CHAVE, peso_faltante: '15' }, db);
  assert.equal(r.nf, '1001');
  assert.equal(r.cliente, 'CLIENTE TESTE LTDA');
  assert.equal(r.planta, ''); // a instrução filial não é a planta: a ficha completa pela NF
  assert.equal(r.placa, 'ABC1D23');
  assert.equal(r.peso_faturado, 1000);
  assert.equal(r.valor_faturado, 5000);
  assert.equal(r.peso_faltante, 15);
  assert.equal(r.etapa, 'aviso');
  assert.ok(r.datas.aviso);
  assert.equal('chave_nf' in r, false);
});

test('recusa NF que não está no banco', () => {
  const db = banco();
  assert.equal(statusDe(() => a.criarAnomalia(entradaMinima({ chave_nf: 'inexistente', nf: '777', cliente: 'X' }), db)), 400);
  assert.equal(statusDe(() => a.criarAnomalia(entradaMinima({ chave_nf: '' }), db)), 400);
});

test('NF e cliente sempre vêm da nota do banco', () => {
  const db = banco();
  const r = a.criarAnomalia(entradaMinima({ nf: '777', cliente: 'DIGITADO' }), db);
  assert.equal(r.nf, '1001');
  assert.equal(r.cliente, 'CLIENTE TESTE LTDA');
});

test('validação de entrada', () => {
  const db = banco();
  assert.equal(statusDe(() => a.criarAnomalia(entradaMinima({ tipo: 'inventado' }), db)), 400);
  assert.equal(statusDe(() => a.criarAnomalia(entradaMinima({ peso_faltante: 'abc' }), db)), 400);
  assert.equal(statusDe(() => a.criarAnomalia(entradaMinima({ peso_faltante: Infinity }), db)), 400);
  assert.equal(statusDe(() => a.criarAnomalia(entradaMinima({ vencimento_titulo: '2026-02-31' }), db)), 400);
  assert.equal(statusDe(() => a.criarAnomalia(entradaMinima({ vencimento_titulo: '09/12/2026' }), db)), 400);
  assert.equal(a.criarAnomalia(entradaMinima({ vencimento_titulo: '' }), db).vencimento_titulo, '');
  assert.equal(a.criarAnomalia(entradaMinima({ vencimento_titulo: '2026-12-09' }), db).vencimento_titulo, '2026-12-09');
});

test('números: só número ou texto decimal, nunca negativo, hex, lista ou objeto', () => {
  const db = banco();
  for (const ruim of [-1, '-5', '0x10', [5], { a: 1 }, true, '1e3', '1,2,3']) {
    assert.equal(statusDe(() => a.criarAnomalia(entradaMinima({ peso_faltante: ruim }), db)), 400, String(JSON.stringify(ruim)));
  }
  assert.equal(a.criarAnomalia(entradaMinima({ peso_faltante: ' 12,5 ' }), db).peso_faltante, 12.5);
  assert.equal(a.criarAnomalia(entradaMinima({ peso_faltante: 0 }), db).peso_faltante, 0);
});

test('vencimento_titulo é validado inteiro antes de truncar', () => {
  const db = banco();
  assert.equal(statusDe(() => a.criarAnomalia(entradaMinima({ vencimento_titulo: '2026-12-09garbage' }), db)), 400);
  assert.equal(a.criarAnomalia(entradaMinima({ vencimento_titulo: ' 2026-12-09 ' }), db).vencimento_titulo, '2026-12-09');
});

test('lista traz no máximo 500 encerradas, mais recentes primeiro, e nunca perde uma aberta', () => {
  const db = banco();
  const ids: number[] = [];
  for (let i = 1; i <= 502; i += 1) ids.push(a.criarAnomalia(entradaMinima(), db).id);
  db.prepare("UPDATE anomalias SET etapa = 'encerrada' WHERE id > ?").run(ids[0]);
  const lista = a.listarAnomalias({}, db);
  assert.equal(lista.length, 501);
  assert.equal(lista[0].id, ids[501]);
  assert.equal(lista.at(-1)?.id, ids[0]);
});

test('avançar grava a data da nova etapa e respeita a ordem', () => {
  const db = banco();
  const { id } = a.criarAnomalia(entradaMinima(), db);
  const r = a.avancarEtapa(id, db);
  assert.equal(r.etapa, 'ce_enviada');
  assert.ok(r.datas.ce_enviada);
  for (let i = 0; i < ETAPAS.length - 2; i += 1) a.avancarEtapa(id, db);
  assert.equal(a.obterAnomalia(id, db).etapa, 'encerrada');
  assert.equal(statusDe(() => a.avancarEtapa(id, db)), 400);
});

test('avançar a partir de cancelada é 400', () => {
  const db = banco();
  const { id } = a.criarAnomalia(entradaMinima(), db);
  a.cancelarAnomalia(id, 'duplicada', db);
  assert.equal(statusDe(() => a.avancarEtapa(id, db)), 400);
  assert.equal(statusDe(() => a.cancelarAnomalia(id, 'de novo', db)), 400);
});

test('cancelar exige motivo', () => {
  const db = banco();
  const { id } = a.criarAnomalia(entradaMinima(), db);
  assert.equal(statusDe(() => a.cancelarAnomalia(id, '   ', db)), 400);
  assert.equal(statusDe(() => a.cancelarAnomalia(id, undefined, db)), 400);
  const r = a.cancelarAnomalia(id, 'lançada por engano', db);
  assert.equal(r.etapa, 'cancelada');
  assert.equal(r.motivo_cancelamento, 'lançada por engano');
});

test('atualizar só mexe em campos editáveis e valida', () => {
  const db = banco();
  const { id, datas } = a.criarAnomalia(entradaMinima(), db);
  const r = a.atualizarAnomalia(id, { etapa: 'encerrada', datas: {}, id: 99, ce: ' CE-1 ', valor_aprovado: '420,5' }, db);
  assert.equal(r.etapa, 'aviso');
  assert.deepEqual(r.datas, datas);
  assert.equal(r.id, id);
  assert.equal(r.ce, 'CE-1');
  assert.equal(r.valor_aprovado, 420.5);
  assert.equal(statusDe(() => a.atualizarAnomalia(id, { tipo: 'x' }, db)), 400);
  assert.equal(statusDe(() => a.atualizarAnomalia(9999, {}, db)), 404);
});

test('listar filtra por etapa, tipo e busca', () => {
  const db = banco();
  const um = a.criarAnomalia(entradaMinima({ chave_nf: outraNota(db, '1', 'ALFA') }), db);
  a.criarAnomalia(entradaMinima({ chave_nf: outraNota(db, '2', 'BETA'), tipo: 'qualidade' }), db);
  a.avancarEtapa(um.id, db);
  assert.equal(a.listarAnomalias({}, db).length, 2);
  assert.equal(a.listarAnomalias({ etapa: 'ce_enviada' }, db).length, 1);
  assert.equal(a.listarAnomalias({ tipo: 'qualidade' }, db)[0].cliente, 'BETA');
  assert.equal(a.listarAnomalias({ q: 'alf' }, db)[0].nf, '1');
  assert.equal(a.listarAnomalias({ q: '%' }, db).length, 0);
});

test('prazos: padrões, edição e validação', () => {
  const db = banco();
  const p = a.lerPrazos(db);
  assert.equal(p.aviso, 44);
  assert.equal(p.ce_enviada, 24);
  assert.equal(p.ra_recebida, null);
  assert.equal(p.ap_recebida, null);
  assert.equal(p.desconto_solicitado, 24);
  assert.equal(p.alerta_titulo_dias, 3);
  const novo = a.salvarPrazos({ ra_recebida: 48, aviso: null, alerta_titulo_dias: 5 }, db);
  assert.equal(novo.ra_recebida, 48);
  assert.equal(novo.aviso, null);
  assert.equal(novo.alerta_titulo_dias, 5);
  a.prepararAnomalias(db);
  assert.equal(a.lerPrazos(db).aviso, null);
  assert.equal(statusDe(() => a.salvarPrazos({ inventado: 1 }, db)), 400);
  assert.equal(statusDe(() => a.salvarPrazos({ aviso: -1 }, db)), 400);
  assert.equal(statusDe(() => a.salvarPrazos({ aviso: 'x' }, db)), 400);
  assert.equal(statusDe(() => a.salvarPrazos({ alerta_titulo_dias: null }, db)), 400);
});

test('buscar notas por número ou destinatário, limitado a 20', () => {
  const db = banco();
  assert.equal(a.buscarNotas('1001', db)[0].chave, CHAVE);
  assert.equal(a.buscarNotas('teste', db).length, 1);
  assert.equal(a.buscarNotas('', db).length, 0);
  assert.equal(a.buscarNotas('zzz', db).length, 0);
  const inserir = db.prepare(
    "INSERT INTO notas_drive (chave, numero, destinatario, atualizado_em) VALUES (?, ?, 'MUITOS LTDA', 'x')",
  );
  for (let i = 0; i < 30; i += 1) inserir.run(`k${i}`, `9${i}`);
  assert.equal(a.buscarNotas('muitos', db).length, 20);
});

test('campos da CE: pedido, devolução, itens e resposta da JBS', () => {
  const db = banco();
  const { id } = a.criarAnomalia(entradaMinima(), db);
  const itens = [{ produto: ' PRODUTO A ', faturado_kg: '100,5', quebra_kg: 1, preco: '10' }];
  const r = a.atualizarAnomalia(
    id,
    { pedido: '77', transportadora: 'T', nf_devolucao: '900', data_devolucao: '2026-12-02', valor_devolucao: '20,5', itens_ce: itens, peso_aceito: '0,8' },
    db,
  );
  assert.equal(r.pedido, '77');
  assert.equal(r.data_devolucao, '2026-12-02');
  assert.equal(r.valor_devolucao, 20.5);
  assert.equal(r.peso_aceito, 0.8);
  assert.deepEqual(r.itens_ce, [{ produto: 'PRODUTO A', faturado_kg: 100.5, quebra_kg: 1, preco: 10 }]);
  assert.deepEqual(a.criarAnomalia(entradaMinima(), db).itens_ce, []);
  assert.equal(statusDe(() => a.atualizarAnomalia(id, { itens_ce: 'x' }, db)), 400);
  assert.equal(statusDe(() => a.atualizarAnomalia(id, { itens_ce: [{ produto: 'A', quebra_kg: -1 }] }, db)), 400);
  assert.equal(statusDe(() => a.atualizarAnomalia(id, { data_devolucao: '02/12/2026' }, db)), 400);
});

test('banco antigo ganha as colunas novas', () => {
  const db = new DatabaseSync(':memory:');
  drive.prepararTabelas(db);
  db.exec("CREATE TABLE anomalias (id INTEGER PRIMARY KEY AUTOINCREMENT, nf TEXT NOT NULL, chave_nf TEXT NOT NULL DEFAULT '', cliente TEXT NOT NULL, planta TEXT NOT NULL DEFAULT '', placa TEXT NOT NULL DEFAULT '', motorista TEXT NOT NULL DEFAULT '', rota TEXT NOT NULL DEFAULT '', tipo TEXT NOT NULL, peso_faturado REAL, peso_faltante REAL, valor_faturado REAL, valor_pedido REAL, valor_aprovado REAL, ce TEXT NOT NULL DEFAULT '', ra TEXT NOT NULL DEFAULT '', ap TEXT NOT NULL DEFAULT '', vencimento_titulo TEXT NOT NULL DEFAULT '', etapa TEXT NOT NULL, datas TEXT NOT NULL, motivo_cancelamento TEXT NOT NULL DEFAULT '', observacoes TEXT NOT NULL DEFAULT '', criado_em TEXT NOT NULL)");
  a.prepararAnomalias(db);
  a.prepararAnomalias(db);
  const cols = db.prepare('PRAGMA table_info(anomalias)').all().map((c) => (c as { name: string }).name);
  for (const c of ['pedido', 'transportadora', 'nf_devolucao', 'data_devolucao', 'valor_devolucao', 'itens_ce', 'peso_aceito']) assert.ok(cols.includes(c), c);
});

test('editar não troca NF nem cliente vindos do banco', () => {
  const db = banco();
  const { id } = a.criarAnomalia(entradaMinima(), db);
  const r = a.atualizarAnomalia(id, { nf: '999', cliente: 'OUTRO', ce: 'CE-9' }, db);
  assert.equal(r.nf, '1001');
  assert.equal(r.cliente, 'CLIENTE TESTE LTDA');
  assert.equal(r.ce, 'CE-9');
});

test('a transportadora digitada na criação fica gravada', () => {
  assert.equal(a.criarAnomalia(entradaMinima({ transportadora: 'TRANSP X' }), banco()).transportadora, 'TRANSP X');
});

test('a ficha lê e devolve a transportadora', async () => {
  const { deAnomalia, paraEnvio } = await import('../src/anomalias/formulario.ts' as string);
  const db = banco();
  const salva = a.criarAnomalia(entradaMinima({ transportadora: 'TRANSP X' }), db);
  assert.equal(paraEnvio(deAnomalia(salva), false).transportadora, 'TRANSP X');
});
