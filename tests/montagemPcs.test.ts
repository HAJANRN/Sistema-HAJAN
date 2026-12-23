import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const m = await import('../server/montagem/montagemPcs.js' as string);

/** Banco em memória só com o necessário e nomes fictícios. */
function banco() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE orders (id TEXT PRIMARY KEY, type TEXT, number INTEGER, route TEXT, ship_date TEXT, delivery_date TEXT, delivery_date_override TEXT, plates TEXT);
    CREATE TABLE deliveries (order_id TEXT, seq INTEGER, name TEXT, city TEXT, uf TEXT);
    CREATE TABLE billing (order_id TEXT, source_file TEXT, data TEXT);
    CREATE TABLE emissor_clientes (codigo TEXT, nome_formatado TEXT);
  `);
  m.prepararMontagem(db);
  const pedido = (id: string, numero: number, rota: string, data: string, lojas: [string, string, string][]) => {
    db.prepare("INSERT INTO orders (id, type, number, route, ship_date, delivery_date, plates) VALUES (?, 'PCS', ?, ?, ?, ?, NULL)").run(id, numero, rota, data, data);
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
  db.prepare("INSERT INTO orders (id, type, number, route, ship_date, delivery_date, plates) VALUES ('p3', 'PCS', 12, 'TCM', '2026-11-15', '2026-11-15', NULL)").run();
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

test('produtos da parada: peso vem da soma, valida código e números', () => {
  const db = banco();
  const salva = m.salvarMontagem(
    {
      paradas: [
        {
          nome: 'SUP. BETA SUL',
          cliente: 'SUP BETA SUL (2222)',
          kg: 999,
          produtos: [
            { codigo: '10', descricao: 'Produto Teste', qtd: 100, unidade: 'kg', peso: 1, preco: 20 },
            { codigo: '11', descricao: 'Peça Teste', qtd: 5, unidade: 'pc', peso: 12.5, preco: 30 },
          ],
        },
        { nome: 'ESC ESCRITORIO FICTICIO', kg: 300, origem_kg: 'manual' },
      ],
    },
    null,
    db,
  );
  assert.equal(salva.paradas[0].kg, 162.5);
  assert.equal(salva.paradas[0].origem_kg, 'produtos');
  assert.equal(salva.paradas[0].cliente, 'SUP BETA SUL (2222)');
  assert.equal(salva.paradas[0].produtos.length, 2);
  assert.deepEqual([salva.paradas[1].kg, salva.paradas[1].origem_kg, salva.paradas[1].produtos], [300, 'manual', []]);
  assert.throws(() => m.salvarMontagem({ paradas: [{ nome: 'X', produtos: [{ codigo: '', qtd: 1 }] }] }, null, db), /escolha o produto em X/);
  assert.throws(() => m.salvarMontagem({ paradas: [{ nome: 'X', produtos: [{ codigo: '1', qtd: -1 }] }] }, null, db), /quantidade inválido/);
  assert.throws(() => m.salvarMontagem({ paradas: [{ nome: 'X', produtos: [{ codigo: '1', qtd: 1, preco: 'abc' }] }] }, null, db), /preço inválido/);
});

test('último preço: por cliente (código) e por produto, do pedido mais recente; preço zero não conta', () => {
  const db = banco();
  db.exec('CREATE TABLE emissor_pedidos_clonagem (numero TEXT PRIMARY KEY, criado_em TEXT, payload TEXT)');
  const clone = (numero: string, quando: string, entregas: object[]) =>
    db.prepare('INSERT INTO emissor_pedidos_clonagem VALUES (?, ?, ?)').run(numero, quando, JSON.stringify({ numero, entregas }));
  clone('900', '2026-11-01T10:00:00', [
    { cliente: 'SUP BETA SUL (2222)', produtos: [{ codigo: '10', preco: 18 }] },
    // formato do Emissor Local: rótulo "código - descrição" em `produto`
    { cliente: 'REDE ALFA LOJA CENTRO (111)', produtos: [{ produto: '11 - Peça Teste', preco: 25 }] },
  ]);
  clone('901', '2026-11-08T10:00:00', [
    { cliente: 'SUP BETA SUL (2222)', produtos: [{ codigo: '10', preco: 19.5 }, { codigo: '11', preco: 0 }] },
    { cliente: 'ESC ESCRITORIO FICTICIO (0)', produtos: [{ codigo: '10', preco: 21 }] },
    'lixo',
  ]);
  db.prepare('INSERT INTO emissor_pedidos_clonagem VALUES (?, ?, ?)').run('902', '2026-11-09T10:00:00', '{quebrado');
  const { porCliente, porProduto } = m.ultimosPrecos(db);
  assert.deepEqual(porCliente['2222']['10'], { preco: 19.5, numero: '901', data: '2026-11-08' });
  assert.equal(porCliente['2222']['11'], undefined);
  assert.equal(porCliente['111']['11'].preco, 25);
  assert.equal(porCliente['ESC ESCRITORIO FICTICIO']['10'].preco, 21);
  assert.equal(porProduto['10'].preco, 21);
  assert.equal(porProduto['11'].numero, '900');
  assert.ok(m.panorama(db).precos.porProduto['10']);
  // sem a tabela do Emissor: vazio, sem erro
  assert.deepEqual(m.ultimosPrecos(banco()), { porCliente: {}, porProduto: {} });
});

test('produto de costume: última entrega PÇS da loja, op. 3 pelo destino, CXS e fora do cadastro não contam', () => {
  const db = banco();
  db.exec('CREATE TABLE emissor_pedidos_clonagem (numero TEXT PRIMARY KEY, criado_em TEXT, payload TEXT)');
  db.exec('CREATE TABLE emissor_produtos (codigo TEXT, descricao TEXT, unidade TEXT, peso REAL, categoria TEXT)');
  const produto = db.prepare('INSERT INTO emissor_produtos VALUES (?, ?, ?, ?, ?)');
  produto.run('P1', 'PECA UM', 'pç', 50, 'PÇS');
  produto.run('P2', 'PECA DOIS', 'pç', 60, '');
  produto.run('C1', 'CAIXA UM', 'cx', 10, 'CXS');
  const clone = (numero: string, quando: string, entregas: object[]) =>
    db.prepare('INSERT INTO emissor_pedidos_clonagem VALUES (?, ?, ?)').run(numero, quando, JSON.stringify({ numero, entregas }));
  clone('2600', '2026-11-01T10:00:00', [{ operacao: 9, cliente: 'SUP BETA SUL (2222)', produtos: [{ codigo: 'P1' }] }]);
  clone('2601', '2026-11-08T10:00:00', [
    { operacao: 3, cliente: 'CD BETA (9001)', destino: 'SUP BETA SUL (2222)', produtos: [{ codigo: 'P2' }, { codigo: 'P1' }] },
    { operacao: 9, cliente: 'REDE ALFA LOJA CENTRO (111)', produtos: [{ codigo: 'P1' }] },
  ]);
  clone('2602', '2026-11-15T10:00:00', [
    { operacao: 9, cliente: 'REDE ALFA LOJA CENTRO (111)', produtos: [{ codigo: 'C1' }, { codigo: 'X9' }] },
    { operacao: 3, cliente: 'CD BETA (9001)', destino: 'SEM DESTINO', produtos: [{ codigo: 'P1' }] },
  ]);
  const c = m.costumePorLoja(db);
  assert.deepEqual(c['2222'], { codigos: ['P2', 'P1'], numero: '2601', data: '2026-11-08' });
  assert.deepEqual(c['111'], { codigos: ['P1'], numero: '2601', data: '2026-11-08' });
  assert.equal(c['9001'], undefined);
  assert.equal(Object.keys(c).length, 2);
  assert.deepEqual(m.panorama(db).costume['2222'].codigos, ['P2', 'P1']);
  assert.deepEqual(m.costumePorLoja(banco()), {});
});

test('produto de costume: categoria PÇS escrita de outro jeito (Pçs, Ç decomposto, espaços) também conta', () => {
  const db = banco();
  db.exec('CREATE TABLE emissor_pedidos_clonagem (numero TEXT PRIMARY KEY, criado_em TEXT, payload TEXT)');
  db.exec('CREATE TABLE emissor_produtos (codigo TEXT, descricao TEXT, unidade TEXT, peso REAL, categoria TEXT)');
  const produto = db.prepare('INSERT INTO emissor_produtos VALUES (?, ?, ?, ?, ?)');
  produto.run('P1', 'PECA UM', 'pç', 50, ' Pçs ');
  produto.run('P2', 'PECA DOIS', 'pç', 60, 'PÇS');
  produto.run('P3', 'PECA TRES', 'pç', 60, null);
  db.prepare('INSERT INTO emissor_pedidos_clonagem VALUES (?, ?, ?)').run(
    '2600',
    '2026-11-01T10:00:00',
    JSON.stringify({ entregas: [{ operacao: 9, cliente: 'SUP BETA SUL (2222)', produtos: [{ codigo: 'P1' }, { codigo: 'P2' }, { codigo: 'P3' }] }] }),
  );
  assert.deepEqual(m.costumePorLoja(db)['2222'].codigos, ['P1', 'P2', 'P3']);
});

test('próximo nº PÇS segue o acompanhamento de cargas e ignora número fora da faixa', () => {
  const db = banco();
  assert.equal(m.proximoNumeroPcs(db), null); // só pedidos 10 e 11: nenhum na faixa PÇS
  db.prepare("INSERT INTO orders (id, type, number, route, ship_date, delivery_date, plates) VALUES ('p9', 'PCS', 2650, 'TCM', '2026-12-01', '2026-12-02', NULL)").run();
  db.prepare("INSERT INTO orders (id, type, number, route, ship_date, delivery_date, plates) VALUES ('p10', 'PCS', 25601, 'ATO', '2026-12-01', '2026-12-02', NULL)").run();
  assert.equal(m.proximoNumeroPcs(db), '2651');
  db.exec('CREATE TABLE emissor_pedidos_semana (numero TEXT, categoria TEXT)');
  db.prepare("INSERT INTO emissor_pedidos_semana VALUES ('2651', 'PÇS'), ('3835', 'CXS')").run();
  assert.equal(m.proximoNumeroPcs(db), '2652');
  assert.equal(m.panorama(db).proximo_numero_pcs, '2652');
});

test('operação 3: último faturamento por loja de remessa e campo faturamento na parada', () => {
  const db = banco();
  db.exec('CREATE TABLE emissor_pedidos_clonagem (numero TEXT PRIMARY KEY, criado_em TEXT, payload TEXT)');
  const clone = (numero: string, quando: string, entregas: object[]) =>
    db.prepare('INSERT INTO emissor_pedidos_clonagem VALUES (?, ?, ?)').run(numero, quando, JSON.stringify({ numero, entregas }));
  clone('2600', '2026-11-01T10:00:00', [
    // formato do Emissor Local: "Operação 3: <destino>"
    { operacao: 'Operação 3: SUP BETA SUL (2222)', cliente: 'CD BETA ANTIGO (9000)', destino: 'SUP BETA SUL (2222)' },
    { operacao: 9, cliente: 'REDE ALFA LOJA CENTRO (111)', destino: '' },
  ]);
  clone('2601', '2026-11-08T10:00:00', [
    { operacao: 3, cliente: 'CD BETA (9001)', destino: 'SUP BETA SUL (2222)' },
    { operacao: 3, cliente: 'CD BETA (9001)', destino: 'SEM DESTINO' },
    { operacao: 'Operação 9', cliente: 'SUP BETA LESTE (3333)', destino: '' },
  ]);
  const anterior = m.faturamentoAnterior(db);
  assert.deepEqual(anterior['2222'], { cliente: 'CD BETA (9001)', numero: '2601', data: '2026-11-08' });
  assert.equal(anterior['3333'], undefined);
  assert.equal(anterior['111'], undefined);
  assert.equal(Object.keys(anterior).length, 1);
  assert.ok(m.panorama(db).faturamento_anterior['2222']);

  const salva = m.salvarMontagem(
    { paradas: [{ nome: 'SUP. BETA SUL', cliente: 'SUP BETA SUL (2222)', faturamento: ' CD BETA (9001) ' }, { nome: 'SUP. BETA LESTE' }] },
    null,
    db,
  );
  assert.equal(salva.paradas[0].faturamento, 'CD BETA (9001)');
  assert.equal(salva.paradas[1].faturamento, null);
});

test('panorama traz as unidades ativas com cidade e UF; banco sem cadastro de unidades dá lista vazia', () => {
  const semCadastro = banco();
  assert.deepEqual(m.panorama(semCadastro).unidades, []);
  const db = banco();
  db.exec('CREATE TABLE cad_unidades (id INTEGER PRIMARY KEY, sigla TEXT, nome TEXT, cidade TEXT, uf TEXT, ativo INTEGER DEFAULT 1)');
  db.prepare('INSERT INTO cad_unidades (sigla, nome, cidade, uf, ativo) VALUES (?, ?, ?, ?, ?)').run('RED', 'REDENÇÃO', 'Redenção', 'PA', 1);
  db.prepare('INSERT INTO cad_unidades (sigla, nome, cidade, uf, ativo) VALUES (?, ?, ?, ?, ?)').run('ZZZ', 'INATIVA', null, null, 0);
  db.prepare('INSERT INTO cad_unidades (sigla, nome, ativo) VALUES (NULL, ?, 1)').run('SEM SIGLA');
  assert.deepEqual(m.panorama(db).unidades, [{ sigla: 'RED', nome: 'REDENÇÃO', cidade: 'Redenção', uf: 'PA' }]);
});
