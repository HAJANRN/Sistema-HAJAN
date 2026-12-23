import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const a = await import('../server/anomalias/anomalias.js' as string);
const drive = await import('../server/faturamento/driveNotas.js' as string);
const { importarCes } = await import('../server/anomalias/importarAppSheet.js' as string);

function banco() {
  const db = new DatabaseSync(':memory:');
  drive.prepararTabelas(db);
  a.prepararAnomalias(db);
  db.prepare('INSERT INTO notas_drive (chave, numero, destinatario, atualizado_em) VALUES (?, ?, ?, ?)').run('CHAVE-1001', '1001', 'CLIENTE TESTE LTDA', 'x');
  return db;
}
const registro = (extra = {}) => ({
  id: 'r1', ce: '1134/26', criadaEm: '2026-12-22T19:03:35-03:00', nf: '1001', cliente: 'CLIENTE TESTE LTDA', motivo: 'Falta de peso',
  status: 'CE criada', emailEnviado: true, datas: {}, ...extra,
});
const arquivo = (...registros: object[]) => ({ versao: 1, registros });
const importar = (db: DatabaseSync, ...r: object[]) => importarCes(arquivo(...r), { gravarDeFato: true }, db);
const todas = (db: DatabaseSync) => db.prepare('SELECT * FROM anomalias ORDER BY id').all() as Record<string, any>[];

test('corta o que é anterior a 15/11', () => {
  const db = banco();
  const r = importar(db, registro({ id: 'v', ce: '900/26', criadaEm: '2026-11-14T23:00:00-03:00' }), registro({ criadaEm: '2026-11-15T00:30:00-03:00' }));
  assert.equal(r.criar.length, 1);
  assert.match(r.ignorar[0].motivo, /15\/11/);
});

test('sem gravarDeFato não grava nada', () => {
  const db = banco();
  const r = importarCes(arquivo(registro()), { gravarDeFato: false }, db);
  assert.equal(r.criar.length, 1);
  assert.equal(todas(db).length, 0);
});

test('mapeia status e e-mail enviado para a etapa', () => {
  const casos: [string, boolean, string][] = [
    ['AP recebida', false, 'ap_recebida'], ['RAAC recebida', false, 'ra_recebida'], ['CE Enviada', false, 'ce_enviada'],
    ['CE criada', true, 'ce_enviada'], ['CE criada', false, 'aviso'],
  ];
  for (const [status, emailEnviado, etapa] of casos) {
    const db = banco();
    importar(db, registro({ status, emailEnviado }));
    assert.equal(todas(db)[0].etapa, etapa, status);
  }
  const db = banco();
  assert.match(importar(db, registro({ status: 'Outra' })).ignorar[0].motivo, /status desconhecido/);
});

test('grava datas, tipo, produtos e campos da CE', () => {
  const db = banco();
  importar(db, registro({
    status: 'RAAC recebida', datas: { raac: '2026-12-23T10:00:00-03:00' }, ra: '555', pedido: '2658',
    itens: [{ produto: 'Coxão', faturado_kg: 995.4, quebra_kg: 7.728, preco: 26.5 }],
    parcelas: [{ data: '2027-01-05', valor: 26.59 }], revenda: 'CLIENTE R',
  }));
  const x = todas(db)[0];
  assert.equal(x.tipo, 'quebra_peso');
  assert.equal(x.chave_nf, 'CHAVE-1001');
  assert.equal(x.peso_faltante, 7.728);
  assert.equal(x.ra, '555');
  assert.equal(x.pedido, '2658');
  assert.deepEqual(Object.keys(JSON.parse(x.datas)), ['aviso', 'ce_enviada', 'ra_recebida']);
  assert.match(x.observacoes, /Falta de peso/);
  assert.match(x.observacoes, /05\/01\/2027/);
  assert.match(x.observacoes, /CLIENTE R/);
});

test('NF fora das notas, ou de outro cliente, entra sem chave', () => {
  const db = banco();
  importar(db, registro({ nf: '9999' }), registro({ id: 'r2', ce: '1133/26', cliente: 'OUTRO SUPERMERCADO' }));
  assert.deepEqual(todas(db).map((x) => x.chave_nf), ['', '']);
});

test('importar duas vezes não duplica', () => {
  const db = banco();
  importar(db, registro(), registro({ id: 'p', ce: '' }));
  const r = importar(db, registro(), registro({ id: 'p', ce: '' }));
  assert.equal(r.criar.length, 0);
  assert.equal(r.completar.length, 0);
  assert.equal(todas(db).length, 2);
});

test('não sobrescreve o digitado nem volta etapa', () => {
  const db = banco();
  const { id } = a.criarAnomalia({ tipo: 'quebra_peso', chave_nf: 'CHAVE-1001', ce: '1134/26', placa: 'AAA1A11' }, db);
  a.avancarEtapa(id, db);
  a.avancarEtapa(id, db);
  const r = importar(db, registro({ placa: 'ZZZ9Z99', pedido: '2658' }));
  assert.equal(r.completar.length, 1);
  const x = todas(db)[0];
  assert.deepEqual([x.placa, x.pedido, x.etapa, todas(db).length], ['AAA1A11', '2658', 'ra_recebida', 1]);
});

test('mesma CE digitada no HAJAN com outra NF é ignorada', () => {
  const db = banco();
  a.criarAnomalia({ tipo: 'quebra_peso', chave_nf: 'CHAVE-1001', ce: '1134/26' }, db);
  const r = importar(db, registro({ nf: '2002' }));
  assert.match(r.ignorar[0].motivo, /outra NF/);
  assert.equal(todas(db).length, 1);
});

test('valor negativo fica vazio e é anotado', () => {
  const db = banco();
  importar(db, registro({ nf: '9999', valorFaturado: -197900 }));
  assert.equal(todas(db)[0].valor_faturado, null);
  assert.match(todas(db)[0].observacoes, /conferir/);
});

test('CE sem número no padrão entra sem CE; a próxima segue da maior importada', () => {
  const db = banco();
  importar(db, registro({ ce: '1134/26 - Semana 50' }), registro({ id: 's', ce: 'Semana 50/26', nf: '9999' }));
  assert.deepEqual(todas(db).map((x) => x.ce), ['1134/26', '']);
  assert.match(todas(db)[1].observacoes, /Semana 50\/26/);
  assert.equal(a.proximaNumeroCe(db, new Date('2026-12-23T12:00:00Z')), '1135/26');
});

test('arquivo sem versao 1 dá 400', () => {
  for (const ruim of [null, {}, { versao: 2, registros: [] }, { versao: 1 }]) {
    assert.throws(() => importarCes(ruim, { gravarDeFato: true }, banco()), { status: 400 });
  }
});

test('NF igual de outro cliente não recebe a CE', () => {
  const db = banco();
  a.criarAnomalia({ tipo: 'quebra_peso', chave_nf: 'CHAVE-1001' }, db);
  importar(db, registro({ cliente: 'OUTRO MERCADO', status: 'RAAC recebida' }));
  assert.deepEqual(todas(db).map((x) => [x.cliente, x.ce, x.etapa]), [['CLIENTE TESTE LTDA', '', 'aviso'], ['OUTRO MERCADO', '1134/26', 'ra_recebida']]);
});

test('só a primeira palavra igual não é o mesmo cliente', () => {
  const db = banco();
  importar(db, registro({ cliente: 'CLIENTE OUTRO' }));
  assert.equal(todas(db)[0].chave_nf, '');
});

test('parcelas e avisos entram mesmo com observação já escrita', () => {
  const db = banco();
  a.criarAnomalia({ tipo: 'quebra_peso', chave_nf: 'CHAVE-1001', ce: '1134/26', observacoes: 'Cadastrada do e-mail' }, db);
  const r = importar(db, registro({ parcelas: [{ data: '2027-01-05', valor: -1 }], revenda: 'CLIENTE R' }));
  assert.equal(r.completar.length, 1);
  assert.match(todas(db)[0].observacoes, /^Cadastrada do e-mail\n[\s\S]*conferir: parcela 1[\s\S]*CLIENTE R/);
  importar(db, registro({ revenda: 'CLIENTE R' }));
  assert.equal(todas(db)[0].observacoes.match(/CLIENTE R/g)?.length, 1);
});

test('CE já usada em outra NF é ignorada em qualquer ordem e na segunda importação', () => {
  const db = banco();
  a.criarAnomalia({ tipo: 'quebra_peso', chave_nf: 'CHAVE-1001', ce: '1134/26' }, db);
  const igual = registro();
  const outra = registro({ id: 'r2', nf: '2002' });
  assert.equal(importar(db, igual, outra).ignorar.length, 1);
  assert.equal(importar(db, igual, outra).criar.length, 0);
  assert.equal(todas(db).length, 1);
});

test('identificador repetido, número de CE e valores absurdos', () => {
  const db = banco();
  const r = importar(db, registro({ nf: '9999', ce: '113500/26', valorFaturado: 1e15 }), registro({ ce: '1133/26' }));
  assert.match(r.ignorar[0].motivo, /repetido/);
  assert.deepEqual([todas(db)[0].ce, todas(db)[0].valor_faturado], ['', null]);
  assert.match(todas(db)[0].observacoes, /113500\/26/);
});

test('NF com zeros à esquerda casa; datas das etapas não voltam', () => {
  const db = banco();
  a.criarAnomalia({ tipo: 'quebra_peso', chave_nf: 'CHAVE-1001' }, db, '2026-12-10T12:00:00Z');
  importar(db, registro({ nf: '001001', status: 'RAAC recebida', criadaEm: '2026-12-01T12:00:00Z', datas: { ceEnviada: '2026-12-02T12:00:00Z' } }));
  assert.equal(todas(db).length, 1);
  const datas = JSON.parse(todas(db)[0].datas);
  assert.ok(datas.ce_enviada >= datas.aviso && datas.ra_recebida >= datas.ce_enviada);
});

test('motivos do AppSheet viram os tipos do HAJAN', () => {
  for (const [motivo, tipo] of [['Falta de caixa', 'troca_falta_peca'], ['Próximo ao Vencimento', 'validade'], ['SOBRA DE PESO', 'sobra_peso'], ['', 'outro']]) {
    const db = banco();
    importar(db, registro({ motivo }));
    assert.equal(todas(db)[0].tipo, tipo, motivo);
  }
});

const { completarCe } = await import('../server/anomalias/ceAutomatica.js' as string);

test('sem nota ligada, a ficha não puxa a NF de mesmo número de outro cliente', () => {
  const db = banco();
  db.prepare("UPDATE notas_drive SET placa = 'XYZ1A23', itens = ? WHERE chave = 'CHAVE-1001'").run(JSON.stringify([{ codigo: '1', quantidade: 10 }]));
  importar(db, registro({ cliente: 'OUTRO MERCADO' }));
  const anomalia = a.obterAnomalia(todas(db)[0].id, db);
  assert.equal(a.comItensDaNota(anomalia, db).itens_nota, undefined);
  assert.ok(!completarCe(anomalia, db).placa);
});

test('cancelada no HAJAN não é recriada', () => {
  const db = banco();
  const { id } = a.criarAnomalia({ tipo: 'quebra_peso', chave_nf: 'CHAVE-1001' }, db);
  a.cancelarAnomalia(id, 'engano', db);
  assert.match(importar(db, registro()).ignorar[0].motivo, /cancelada/);
  assert.equal(todas(db).length, 1);
});

test('produtos além de 50 são avisados na observação', () => {
  const db = banco();
  importar(db, registro({ itens: Array.from({ length: 51 }, (_, i) => ({ produto: `p${i}`, faturado_kg: 1, quebra_kg: 1, preco: 1 })) }));
  assert.match(todas(db)[0].observacoes, /conferir.*50/);
});

test('a lista não perde anomalias antigas depois de 500', () => {
  const db = banco();
  importar(db, ...Array.from({ length: 501 }, (_, i) => registro({ id: `n${i}`, ce: '', nf: String(5000 + i) })));
  assert.equal(a.listarAnomalias({}, db).length, 501);
});
