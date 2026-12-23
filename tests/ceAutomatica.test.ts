import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

process.env.FRIBOI_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ceauto-'));
const { completarCe, descreverCarga, escreverPedido } = await import('../server/anomalias/ceAutomatica.js');
const { guardarArquivo, listarArquivos, acharArquivo, excluirArquivo } = await import('../server/anomalias/anomaliasArquivos.js');

const CHAVE = '15261002916265013733550010002311971000000000';
function banco(pedidos = 1) {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE anomalias (id INTEGER, chave_nf TEXT);
    CREATE TABLE notas_drive (chave TEXT, numero TEXT, casamento TEXT, inst_filial TEXT, instrucao TEXT, emissao TEXT,
      placa TEXT, placa_veiculo TEXT, transportadora TEXT, cpf_motorista TEXT, situacao TEXT, emit_cidade TEXT, emit_uf TEXT);
    CREATE TABLE cad_unidades (sigla TEXT, nome TEXT, cnpj TEXT, cidade TEXT, uf TEXT);
    CREATE TABLE cad_motoristas (nome TEXT, cpf TEXT);
    CREATE TABLE orders (id TEXT, type TEXT, number INTEGER, route TEXT, branch_instruction TEXT);
    CREATE TABLE deliveries (order_id TEXT, seq INTEGER, name TEXT, city TEXT);
    CREATE TABLE billing (order_id TEXT, data TEXT);
    INSERT INTO anomalias VALUES (1, '${CHAVE}');
    INSERT INTO notas_drive VALUES ('${CHAVE}','231197','c','2614358220','358220','2026-10-19T15:34:23-03:00','QSH7E83','QSH7E83',
      'GABRI TRANSPORTES','06848334332','autorizada','Redenção','PA');
    INSERT INTO cad_unidades VALUES ('RED','REDENÇÃO',NULL,'REDENÇÃO','PA'), ('CGR','CAMPO GRANDE - CGR',NULL,'CAMPO GRANDE','MS'), ('CPG','CAMPO GRANDE',NULL,'CAMPO GRANDE','MS');
    INSERT INTO cad_motoristas VALUES ('06848334332','06848334332');
  `);
  for (let i = 0; i < pedidos; i += 1) {
    db.exec(`INSERT INTO orders VALUES ('p${i}','CXS',${3900 + i},'RED','358220');
      INSERT INTO deliveries VALUES ('p${i}',1,'A','Natal'), ('p${i}',2,'B','Natal');`);
  }
  return db;
}
const vazia = { id: 1, nf: '231197', planta: '2614358220', placa: '', motorista: '', transportadora: '', pedido: '', carga: '', data_embarque: '', rota: '' };

test('a nota e o pedido completam a CE, e a instrução filial sai do lugar da planta', () => {
  const r = completarCe(vazia, banco());
  assert.equal(r.planta, 'RED');
  assert.equal(r.motorista, 'CPF 068.483.343-32');
  assert.equal(r.transportadora, 'GABRI TRANSPORTES');
  assert.equal(r.data_embarque, '2026-10-19');
  assert.equal(r.pedido, '3900 RED');
  assert.equal(r.carga, '2 entregas');
});

test('o que já foi preenchido fica', () => {
  const r = completarCe({ ...vazia, planta: 'TCM', motorista: 'THIAGO', carga: 'Bitruck c/ 12 entregas' }, banco());
  assert.deepEqual([r.planta, r.motorista, r.carga], ['TCM', 'THIAGO', 'Bitruck c/ 12 entregas']);
});

test('cidade com duas unidades fica por extenso, sem chutar a sigla', () => {
  const db = banco();
  db.exec("UPDATE notas_drive SET emit_cidade = 'Campo Grande', emit_uf = 'MS'");
  assert.equal(completarCe(vazia, db).planta, 'CAMPO GRANDE/MS');
});

test('dois pedidos com a mesma instrução: pedido e carga ficam vazios', () => {
  const r = completarCe(vazia, banco(2));
  assert.deepEqual([r.pedido, r.carga], ['', '']);
});

test('arquivo da anomalia: guarda, lista, não abre por outra anomalia e exclui', () => {
  const db = new DatabaseSync(':memory:');
  const a = guardarArquivo(1, '../x/Pesagem.pdf', Buffer.from('%PDF'), db);
  assert.equal(a.name, 'Pesagem.pdf');
  assert.equal(listarArquivos(1, db).length, 1);
  assert.throws(() => acharArquivo(2, a.id, db), /não encontrado/);
  assert.throws(() => guardarArquivo(1, 'pagina.html', Buffer.from('<p>'), db), /não aceito/);
  assert.throws(() => guardarArquivo(1, 'vazio.pdf', Buffer.alloc(0), db), /vazio/);
  excluirArquivo(1, a.id, db);
  assert.equal(listarArquivos(1, db).length, 0);
});

test('pedido e carga saem iguais por Cargas e pela nota: sem repetir cliente nem contar o escritório', () => {
  assert.equal(escreverPedido({ type: 'PCS', number: 2658, route: 'TCM' }), '2658 TCM');
  assert.equal(escreverPedido({ type: 'CHQ', number: 12, route: 'TCM' }), 'CHQ 12 TCM');
  const linha = (seq: number, name: string) => ({ seq, name, city: 'Natal' });
  assert.equal(descreverCarga([linha(1, 'A'), linha(2, 'B'), linha(3, 'A'), linha(4, 'ESC')]), '2 entregas');
});

test('sem instrução no pedido, vale o pedido em que o faturamento lista a NF', () => {
  const db = banco(0);
  db.exec(`INSERT INTO orders VALUES ('f','PCS',2658,'TCM',NULL);
    INSERT INTO billing VALUES ('f', '{"invoices":[{"number":"231197","date":"2026-10-19"}]}');`);
  assert.equal(completarCe(vazia, db).pedido, '2658 TCM');
  // mesmo número em outra data é outra nota (cada planta numera as suas)
  db.exec(`UPDATE billing SET data = '{"invoices":[{"number":"231197","date":"2026-05-02"}]}'`);
  assert.equal(completarCe(vazia, db).pedido, '');
});

function comPlanilhas(ra: object[] = [], ap: object[] = []) {
  const db = banco();
  db.exec('CREATE TABLE abat_linhas (tipo TEXT, dados TEXT)');
  const inserir = db.prepare('INSERT INTO abat_linhas VALUES (?, ?)');
  for (const l of ra) inserir.run('ra', JSON.stringify(l));
  for (const l of ap) inserir.run('ap', JSON.stringify(l));
  return db;
}
const doCliente = { ...vazia, cliente: 'CLIENTE TESTE LTDA', nf_devolucao: '', valor_devolucao: null };
const linhaRa = { nfOrigem: '231197', nfd: '627285', cliente: 'CLIENTE TESTE LTDA', valor: 47927 };
const devolucao = (a: object, db = comPlanilhas()) => {
  const r = completarCe(a, db);
  return [r.nf_devolucao, r.valor_devolucao];
};

test('NFD e valor vêm da planilha de RA, em reais', () => {
  assert.deepEqual(devolucao(doCliente, comPlanilhas([linhaRa])), ['627285', 479.27]);
});

test('planilha de APs dá só o número; a anomalia sem nota no Drive também é completada', () => {
  const ap = { nf: '231197', nfd: '11', lojaNome: 'CLIENTE TESTE LTDA', saldo: 100 };
  assert.deepEqual(devolucao(doCliente, comPlanilhas([], [ap])), ['11', null]);
  assert.deepEqual(devolucao({ ...doCliente, id: 9, nf: '999' }, comPlanilhas([{ ...linhaRa, nfOrigem: '999' }])), ['627285', 479.27]);
});

test('não preenche NFD de outro cliente, de outra NF, nem quando há duas', () => {
  for (const linhas of [[{ ...linhaRa, cliente: 'OUTRO MERCADO' }], [{ ...linhaRa, nfOrigem: '1' }], [linhaRa, { ...linhaRa, nfd: '2' }]]) {
    assert.deepEqual(devolucao(doCliente, comPlanilhas(linhas)), ['', null]);
  }
});

test('o que já está escrito não muda; o valor só entra para o mesmo número de NFD', () => {
  const db = comPlanilhas([linhaRa]);
  assert.deepEqual(devolucao({ ...doCliente, nf_devolucao: '627285' }, db), ['627285', 479.27]);
  assert.deepEqual(devolucao({ ...doCliente, nf_devolucao: '5' }, db), ['5', null]);
  assert.deepEqual(devolucao({ ...doCliente, nf_devolucao: '627285', valor_devolucao: 10 }, db), ['627285', 10]);
});

test('a data do faturamento da nota vale sobre a data que estava gravada', () => {
  const r = completarCe({ ...vazia, data_embarque: '2026-10-24' }, banco());
  assert.deepEqual([r.data_embarque, r.data_faturamento], ['2026-10-19', '2026-10-19']);
  const semNota = completarCe({ ...vazia, id: 99, nf: '999', data_embarque: '2026-10-24' }, banco());
  assert.deepEqual([semNota.data_embarque, semNota.data_faturamento], ['2026-10-24', undefined]);
});
