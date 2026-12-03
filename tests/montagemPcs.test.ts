import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const m = await import('../server/montagemPcs.js' as string);

/** Banco em memória só com o necessário e nomes fictícios. */
function banco() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE orders (id TEXT PRIMARY KEY, type TEXT, number INTEGER, route TEXT, ship_date TEXT, delivery_date TEXT, plates TEXT);
    CREATE TABLE deliveries (order_id TEXT, seq INTEGER, name TEXT, city TEXT, uf TEXT);
    CREATE TABLE billing (order_id TEXT, source_file TEXT, data TEXT);
    CREATE TABLE emissor_clientes (codigo TEXT, nome_formatado TEXT);
  `);
  m.prepararMontagem(db);
  const pedido = (id: string, numero: number, rota: string, data: string, lojas: [string, string, string][]) => {
    db.prepare("INSERT INTO orders VALUES (?, 'PCS', ?, ?, ?, ?, NULL)").run(id, numero, rota, data, data);
    lojas.forEach(([nome, cidade, uf], i) => db.prepare('INSERT INTO deliveries VALUES (?, ?, ?, ?, ?)').run(id, i + 1, nome, cidade, uf));
  };
  const faturamento = (id: string, arquivo: string, notas: object[]) =>
    db.prepare('INSERT INTO billing VALUES (?, ?, ?)').run(id, arquivo, JSON.stringify({ invoices: notas }));
  db.prepare('INSERT INTO emissor_clientes VALUES (?, ?)').run('111', 'REDE ALFA LOJA CENTRO (111)');

  pedido('p1', 10, 'TCM', '2026-11-01', [
    ['REDE ALFA LOJA CENTRO #(N/R-W/)#', 'CIDADE UM', 'RN'],
    ['REDE ALFA LOJA NORTE', 'CIDADE DOIS', 'RN'],
    ['SUP. BETA SUL', 'CIDADE TRES', 'CE'],
    ['SUP. BETA LESTE', 'CIDADE TRES', 'CE'],
  ]);
  pedido('p2', 11, 'TCM', '2026-11-08', [
    ['REDE ALFA LOJA CENTRO (111)', 'CIDADE UM', 'RN'],
    ['SUP. BETA SUL', 'CIDADE TRES', 'CE'],
    ['SUP. BETA LESTE', 'CIDADE TRES', 'CE'],
    ['ESC ESCRITORIO FICTICIO', '', 'BR'],
  ]);
  const notasP1 = [
    { number: '1', series: '1', kind: 'venda', clientCode: '111', client: 'X', kg: 1000 },
    { number: '2', series: '1', kind: 'venda', clientCode: '999', client: 'CD BETA FICTICIO', clientOfficial: 'CD BETA', kg: 4000 },
    { number: '3', series: '1', kind: 'devolucao', clientCode: '111', client: 'X', kg: 50 },
  ];
  // a mesma nota em dois arquivos de faturamento conta uma vez só
  faturamento('p1', 'fat-a.xlsx', notasP1);
  faturamento('p1', 'fat-b.xlsx', notasP1);
  faturamento('p2', 'fat-b.xlsx', [
    { number: '4', series: '1', kind: 'venda', clientCode: '111', client: 'X', kg: 3000 },
    { number: '5', series: '1', kind: 'venda', clientCode: '999', client: 'CD BETA FICTICIO', clientOfficial: 'CD BETA', kg: 6000 },
  ]);
  return db;
}

test('nome e chave da loja ignoram marca de regra, código e acento; marca agrupa a rede', () => {
  assert.equal(m.nomeLimpo('REDE ALFA LOJA CENTRO #(N/R-W/)# (111)'), 'REDE ALFA LOJA CENTRO');
  assert.equal(m.chaveLoja('Sup. São João (Centro)'), 'SUP SAO JOAO CENTRO');
  assert.equal(m.codigoNoNome('REDE ALFA (111)'), '111');
  assert.equal(m.marcaDaLoja('SUP. BETA SUL'), 'BETA');
  assert.equal(m.marcaDaLoja('J L FICTICIO LOJA 01'), 'J L FICTICIO');
  assert.equal(m.marcaDaLoja('CIA GAMA SUPERMERCADOS'), 'GAMA');
});

test('histórico: peso por loja sem nota repetida nem devolução; CD faturado vira "faturado como"', () => {
  const db = banco();
  const { lojas, faturados } = m.historicoPcs(db);
  const centro = lojas.find((l: { chave: string }) => l.chave === 'REDE ALFA LOJA CENTRO');
  assert.equal(centro.vezes, 2);
  assert.equal(centro.peso_medio_kg, 2000); // (1000 + 3000) / 2
  assert.equal(centro.codigo, '111');
  const esc = lojas.find((l: { chave: string }) => l.chave.startsWith('ESC'));
  assert.equal(esc.escritorio, true);
  assert.equal(faturados.length, 1);
  assert.equal(faturados[0].nome, 'CD BETA');
  assert.equal(faturados[0].cargas, 2);
  assert.equal(faturados[0].peso_medio_kg, 5000);
  assert.deepEqual(faturados[0].lojas, ['SUP BETA LESTE', 'SUP BETA SUL']);
});

test('sugestões por rede e por faturamento; grupo confirmado tira as lojas das sugestões', () => {
  const db = banco();
  let p = m.panorama(db);
  const tipos = p.sugestoes.map((s: { tipo: string; nome: string }) => `${s.tipo}:${s.nome}`).sort();
  assert.deepEqual(tipos, ['faturamento:CD BETA', 'marca:ALFA', 'marca:BETA']);

  const beta = p.sugestoes.find((s: { nome: string }) => s.nome === 'BETA');
  const id = m.criarGrupo({ nome: 'Rede Beta', cor: '#0b63a8', lojas: beta.lojas }, db);
  p = m.panorama(db);
  assert.equal(p.grupos.length, 1);
  assert.equal(p.grupos[0].lojas.length, 2);
  assert.deepEqual(p.sugestoes.map((s: { nome: string }) => s.nome), ['ALFA']);

  assert.throws(() => m.criarGrupo({ nome: 'Outro', lojas: [{ chave: 'SUP BETA SUL', nome: 'SUP. BETA SUL' }] }, db), /já está no grupo Rede Beta/);
  assert.throws(() => m.criarGrupo({ nome: 'Vazio', lojas: [] }, db), /ao menos uma loja/);
  assert.throws(() => m.criarGrupo({ nome: 'Cor', cor: 'vermelho', lojas: beta.lojas }, db), /cor inválida/);

  m.descartarSugestao('ALFA', db);
  assert.equal(m.panorama(db).sugestoes.length, 0);
  m.removerGrupo(id, db);
  assert.equal(m.panorama(db).grupos.length, 0);
});

test('pedido lançado: peso da nota por loja e rateio do que foi faturado para o CD', () => {
  const db = banco();
  const montagem = m.pedidoComoMontagem('p1', db);
  assert.equal(montagem.kg_faturado, 5000);
  const porNome = Object.fromEntries(montagem.paradas.map((p: { nome: string; kg: number; origem_kg: string }) => [p.nome, [p.kg, p.origem_kg]]));
  assert.deepEqual(porNome['REDE ALFA LOJA CENTRO'], [1000, 'nota']);
  assert.deepEqual(porNome['SUP. BETA SUL'], [2000, 'rateio']);
  assert.deepEqual(porNome['SUP. BETA LESTE'], [2000, 'rateio']);
  assert.deepEqual(porNome['REDE ALFA LOJA NORTE'], [null, null]);
  assert.deepEqual(montagem.faturado_sem_loja, []);
  assert.throws(() => m.pedidoComoMontagem('nao-existe', db), /não encontrado/);

  // faturamento só com devolução: pedido conta como não faturado e usa a média de cada loja
  db.prepare("INSERT INTO orders VALUES ('p3', 'PCS', 12, 'TCM', '2026-11-15', '2026-11-15', NULL)").run();
  db.prepare("INSERT INTO deliveries VALUES ('p3', 1, 'REDE ALFA LOJA CENTRO', 'CIDADE UM', 'RN')").run();
  db.prepare('INSERT INTO billing VALUES (?, ?, ?)').run('p3', 'fat-c.xlsx', JSON.stringify({ invoices: [{ number: '9', kind: 'devolucao', kg: 10 }] }));
  const semNota = m.pedidoComoMontagem('p3', db);
  assert.equal(semNota.kg_faturado, null);
  assert.deepEqual([semNota.paradas[0].kg, semNota.paradas[0].origem_kg], [2000, 'media']);
});

test('montagem salva, valida e apaga', () => {
  const db = banco();
  const salva = m.salvarMontagem(
    {
      titulo: 'TCM teste',
      rota: 'tcm',
      data_embarque: '2026-12-10',
      paradas: [
        { nome: 'SUP. BETA SUL', cidade: 'CIDADE TRES', uf: 'ce', kg: 1200 },
        { nome: 'SUP. BETA LESTE', kg: '' },
      ],
    },
    null,
    db,
  );
  assert.equal(salva.rota, 'TCM');
  assert.equal(salva.paradas[0].uf, 'CE');
  assert.equal(salva.paradas[1].kg, null);
  const alterada = m.salvarMontagem({ ...salva, titulo: 'TCM alterada' }, salva.id, db);
  assert.equal(alterada.titulo, 'TCM alterada');
  assert.equal(m.listarMontagens(db).length, 1);
  assert.throws(() => m.salvarMontagem({ data_embarque: '10/12/2026', paradas: [] }, null, db), /data embarque inválida/);
  assert.throws(() => m.salvarMontagem({ paradas: [{ nome: 'X', kg: -5 }] }, null, db), /peso inválido/);
  assert.throws(() => m.salvarMontagem({ paradas: [] }, 999, db), /não encontrada/);
  m.apagarMontagem(salva.id, db);
  assert.equal(m.listarMontagens(db).length, 0);
});
