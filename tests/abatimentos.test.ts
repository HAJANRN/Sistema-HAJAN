import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';

const { prepararCadastros } = await import('../server/cadastros/cadastros.js' as string);
const { prepararAbatimentos, guardar, painel, criarPedido, cancelarPedido, marcarEntrou, dadosDoPedido, registrarPedidoDeFora, pedidosSemResposta } = await import('../server/abatimentos/abatimentos.js' as string);

const T = '0200000001-001';
const T2 = '0200000002-001';
const A = '0100000001-001';
const B = '0100000002-001';
const dia1 = new Date('2026-12-10T12:00:00Z');
const dia2 = new Date('2026-12-11T12:00:00Z');
const dia3 = new Date('2026-12-12T12:00:00Z');
const HOJE = '2026-12-12';

const ap = (titulo: string, saldo: number, mais = {}) => ({ titulo, loja: '500', lojaNome: 'LOJA 500', grupo: '900', grupoNome: 'GRUPO 900', saldo, assinada: true, nfd: '11111', ocorrencia: '1000001', lancamento: '2026-12-01', ...mais });
const titulo = { titulo: T, loja: '500', lojaNome: 'LOJA 500', grupo: '900', grupoNome: 'GRUPO 900', nf: '123', vencimento: '2026-12-22', parcela: 500000, quitado: 0, saldo: 500000, tipoCobranca: 'COB-BOLETO BANCÁRIO', boleto: true };
const outro = { ...titulo, titulo: T2, nf: '124', vencimento: '2026-12-23' };

function comDados(titulos = [titulo, outro], aps = [ap(A, 10000), ap(B, 20000)]) {
  const db = new DatabaseSync(':memory:');
  prepararCadastros(db);
  prepararAbatimentos(db);
  guardar(db, 'titulos', titulos, dia1);
  guardar(db, 'ap', aps, dia1);
  return db;
}
/** Preenche as colunas obrigatórias que o teste não usa. */
function inserir(db: InstanceType<typeof DatabaseSync>, tabela: string, valores: Record<string, string | number>) {
  const colunas = db.prepare(`PRAGMA table_info(${tabela})`).all() as { name: string; notnull: number; dflt_value: unknown; pk: number }[];
  const faltam = colunas.filter((c) => c.notnull && c.dflt_value == null && !c.pk && !(c.name in valores));
  const tudo = { ...Object.fromEntries(faltam.map((c) => [c.name, 'x'])), ...valores };
  db.prepare(`INSERT INTO ${tabela} (${Object.keys(tudo).join(', ')}) VALUES (${Object.keys(tudo).map(() => '?').join(', ')})`).run(...Object.values(tudo));
}
const situacao = (db: unknown) => painel(db, HOJE).pedidos[0].situacao;

test('entra quando o quitado sobe pelo menos o total, e não volta', () => {
  const db = comDados();
  const p = criarPedido(db, { titulo: T, aps: [A, B] }, 'ana', dia1);
  assert.deepEqual([p.total, p.situacao, p.nf], [30000, 'pedido', '123']);
  guardar(db, 'titulos', [{ ...titulo, quitado: 30000, saldo: 470000 }, outro], dia2);
  assert.equal(situacao(db), 'entrou');
  guardar(db, 'titulos', [outro], dia3);
  assert.equal(situacao(db), 'entrou');
});

test('posição igual ou antiga não marca como entrou', () => {
  const db = comDados();
  criarPedido(db, { titulo: T, aps: [A] }, 'ana', dia2);
  guardar(db, 'titulos', [titulo, outro], dia3);
  assert.equal(situacao(db), 'pedido');
  guardar(db, 'titulos', [{ ...titulo, quitado: 99999 }], dia1);
  assert.equal(situacao(db), 'pedido');
});

test('título que some da posição vira conferir, e volta se reaparecer', () => {
  const db = comDados();
  criarPedido(db, { titulo: T, aps: [A] }, 'ana', dia1);
  guardar(db, 'titulos', [outro], dia2);
  assert.equal(situacao(db), 'conferir');
  guardar(db, 'titulos', [titulo, outro], dia3);
  assert.equal(situacao(db), 'pedido');
});

test('AP e título não entram em dois pedidos; cancelar libera', () => {
  const db = comDados();
  const p = criarPedido(db, { titulo: T, aps: [A] }, 'ana', dia1);
  assert.throws(() => criarPedido(db, { titulo: T2, aps: [A] }, 'ana', dia1), { status: 409 });
  assert.throws(() => criarPedido(db, { titulo: T, aps: [B] }, 'ana', dia1), { status: 409 });
  const grupo = painel(db, HOJE).grupos[0];
  assert.deepEqual(grupo.aps.map((a: { livre: boolean }) => a.livre), [false, true]);
  assert.deepEqual([grupo.disponivel, grupo.titulos[0].livre], [20000, false]);
  cancelarPedido(db, p.id);
  assert.equal(criarPedido(db, { titulo: T, aps: [A] }, 'ana', dia1).situacao, 'pedido');
});

test('recusa AP sem assinatura, de outro grupo, repetida, título vencido e total que não cabe', () => {
  const db = comDados([titulo, { ...outro, vencimento: '2026-12-01' }], [ap(A, 100, { assinada: false }), ap(B, 500000), ap('X', 100, { grupo: '7' }), ap('Y', 100)]);
  const tentar = (t: string, aps: string[]) => () => criarPedido(db, { titulo: t, aps }, 'ana', dia1);
  assert.throws(tentar(T, [A]), { status: 400, message: /assinad/ });
  assert.throws(tentar(T, ['X']), { status: 400, message: /grupo/ });
  assert.throws(tentar(T, ['Y', 'Y']), { status: 400 });
  assert.throws(tentar(T, []), { status: 400 });
  assert.throws(tentar(T2, ['Y']), { status: 400, message: /vencer/ });
  assert.throws(tentar(T, [B]), { status: 400, message: /menor/ });
});

test('o CNPJ vem do cadastro pelo código da loja; sem loja fica vazio', () => {
  const db = comDados();
  assert.equal(dadosDoPedido(db, { titulo: T, aps: [A] }, HOJE).cliente.cnpj, '');
  inserir(db, 'cad_clientes', { nome: 'CLIENTE FICTICIO' });
  inserir(db, 'cad_clientes_lojas', { cliente_id: 1, codigo: '500', nome: 'LOJA 500', cnpj: '00000000000100' });
  assert.equal(dadosDoPedido(db, { titulo: T, aps: [A] }, HOJE).cliente.cnpj, '00000000000100');
});

test('os dados de um pedido registrado continuam disponíveis depois de novas planilhas', () => {
  const db = comDados();
  const p = criarPedido(db, { titulo: T, aps: [A] }, 'ana', dia1);
  guardar(db, 'ap', [ap(B, 20000)], dia2);
  const dados = dadosDoPedido(db, { titulo: T, aps: [A] }, HOJE);
  assert.deepEqual([dados.total, dados.aps[0].ocorrencia, dados.titulo.saldo], [10000, '1000001', 500000]);
  marcarEntrou(db, p.id);
  assert.equal(situacao(db), 'entrou');
  assert.throws(() => cancelarPedido(db, 99), { status: 404 });
});

const primeiro = (db: unknown) => painel(db, HOJE).pedidos[0];
const baixado = { ...titulo, quitado: 30000, saldo: 470000 };

test('a prova fica guardada depois que o boleto sai da posição', () => {
  const db = comDados();
  criarPedido(db, { titulo: T, aps: [A, B] }, 'ana', dia1);
  guardar(db, 'titulos', [baixado, outro], dia2);
  guardar(db, 'titulos', [outro], dia3);
  assert.deepEqual(primeiro(db).prova, { em: dia2.toISOString(), quitado: 30000 });
});

test('pedido já marcado à mão ganha a prova quando a posição mostra o desconto', () => {
  const db = comDados();
  const p = criarPedido(db, { titulo: T, aps: [A, B] }, 'ana', dia1);
  marcarEntrou(db, p.id, { aMao: true });
  assert.deepEqual([primeiro(db).aMao, primeiro(db).prova], [true, undefined]);
  guardar(db, 'titulos', [baixado, outro], dia2);
  assert.equal(primeiro(db).prova?.quitado, 30000);
});

test('posição antiga e pedido cancelado não geram prova', () => {
  const db = comDados();
  const p = criarPedido(db, { titulo: T, aps: [A] }, 'ana', dia2);
  guardar(db, 'titulos', [baixado, outro], dia1);
  assert.equal(primeiro(db).prova, undefined);
  cancelarPedido(db, p.id);
  guardar(db, 'titulos', [baixado, outro], dia3);
  assert.equal(primeiro(db).prova, undefined);
});

test('preparar o banco confere a posição atual nos pedidos antigos', () => {
  const db = comDados();
  criarPedido(db, { titulo: T, aps: [A, B] }, 'ana', dia1);
  db.prepare("UPDATE abat_linhas SET dados = ? WHERE tipo = 'titulos' AND dados LIKE ?").run(JSON.stringify(baixado), `%${T}%`);
  db.prepare("UPDATE abat_importacoes SET em = ? WHERE tipo = 'titulos'").run(dia2.toISOString());
  prepararAbatimentos(db);
  assert.equal(primeiro(db).prova?.quitado, 30000);
});

const provas = (db: unknown) => painel(db, HOJE).pedidos.map((p: { prova?: unknown }) => Boolean(p.prova)).reverse();

test('uma baixa só não confirma dois pedidos do mesmo boleto', () => {
  const db = comDados();
  marcarEntrou(db, criarPedido(db, { titulo: T, aps: [A] }, 'ana', dia1).id);
  criarPedido(db, { titulo: T, aps: [B] }, 'ana', dia1);
  guardar(db, 'titulos', [{ ...titulo, quitado: 20000, saldo: 480000 }, outro], dia2);
  assert.deepEqual(provas(db), [false, false]);
  assert.equal(situacao(db), 'pedido');
  guardar(db, 'titulos', [baixado, outro], dia3);
  assert.deepEqual(provas(db), [true, true]);
});

test('sem saber quanto o boleto já tinha quitado, não há prova', () => {
  const db = comDados([outro]);
  registrarPedidoDeFora(db, { nf: '123', titulo: T, vencimento: '2026-12-22', cliente: { nome: 'X', codigo: '1' }, aps: [{ titulo: A, valor: 10000 }] }, dia1);
  guardar(db, 'titulos', [{ ...titulo, quitado: 50000 }, outro], dia2);
  assert.deepEqual([primeiro(db).prova, primeiro(db).situacao], [undefined, 'pedido']);
});

test('sem posição de títulos ainda, ou com valor zero, não há prova', () => {
  const db = prepararAbatimentos(new DatabaseSync(':memory:'));
  registrarPedidoDeFora(db, { nf: '9', titulo: T, vencimento: '', cliente: { nome: 'X', codigo: '1' }, aps: [{ titulo: A, valor: 10000 }] }, dia1);
  db.prepare("INSERT INTO abat_linhas (tipo, dados) VALUES ('titulos', ?)").run(JSON.stringify({ ...titulo, quitado: 50000 }));
  db.prepare("INSERT INTO abat_importacoes (tipo, em) VALUES ('titulos', ?)").run(dia2.toISOString());
  prepararAbatimentos(db);
  assert.equal(db.prepare('SELECT dados FROM abat_pedidos').get().dados.includes('prova'), false);

  const zero = comDados();
  registrarPedidoDeFora(zero, { nf: '123', titulo: T, vencimento: '', cliente: { nome: 'X', codigo: '1' }, aps: [{ titulo: A, valor: 0 }] }, dia1);
  guardar(zero, 'titulos', [titulo, outro], dia2);
  assert.equal(painel(zero, HOJE).pedidos[0].prova, undefined);
});

test('a resposta vale para o vencimento do assunto e para pedidos anteriores a ela', () => {
  const db = comDados();
  const um = criarPedido(db, { titulo: T, aps: [A] }, 'ana', dia1);
  const dois = criarPedido(db, { titulo: T2, aps: [B] }, 'ana', dia1);
  db.prepare("UPDATE abat_pedidos SET dados = json_set(dados, '$.nf', '123')").run();
  const de = (venc: string) => pedidosSemResposta(db, '123', venc, dia2.toISOString()).map((p: { id: number }) => p.id);

  assert.deepEqual(de('2026-12-22'), [um.id]);
  assert.deepEqual(de('2026-12-23'), [dois.id]);
});

test('pedido feito depois da resposta não esconde o anterior já marcado pela posição', () => {
  const db = comDados();
  const um = criarPedido(db, { titulo: T, aps: [A] }, 'ana', dia1);
  marcarEntrou(db, um.id);
  criarPedido(db, { titulo: T, aps: [B] }, 'ana', dia3);

  assert.deepEqual(pedidosSemResposta(db, '123', '2026-12-22', dia2.toISOString()).map((p: { id: number }) => p.id), [um.id]);
});

test('segunda resposta do mesmo boleto não carimba o pedido marcado à mão', () => {
  const db = comDados();
  marcarEntrou(db, criarPedido(db, { titulo: T, aps: [A] }, 'ana', dia1).id, { aMao: true });
  marcarEntrou(db, criarPedido(db, { titulo: T, aps: [B] }, 'ana', dia1).id, { aceitoEm: dia2.toISOString() });
  assert.deepEqual(pedidosSemResposta(db, '123', '2026-12-22', dia3.toISOString()), []);
});

test('pedido com o desconto já provado no boleto não pode ser cancelado', () => {
  const db = comDados();
  const { id } = criarPedido(db, { titulo: T, aps: [A] }, 'ana', dia1);
  guardar(db, 'titulos', [baixado, outro], dia2);
  assert.throws(() => cancelarPedido(db, id), /já saiu do boleto/);
  assert.deepEqual(provas(db), [true]);
});
