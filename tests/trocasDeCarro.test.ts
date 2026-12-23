import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const { refazerCarros, confirmarEntregas, avisoDeTroca, trocasRecentes } = await import('../server/cargas/trocasDeCarro.js' as string);

const futuro = (dias: number) => {
  const d = new Date(Date.now() + dias * 86_400_000);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};
const produto = (categoria = 'CXS') => ({ codigo: '1', descricao: 'P', qtd: 10, unidade: 'kg', peso: 1, preco: 10, prazo: '28 dias', categoria });
const entrega = (pedido_jbs: string, inst_filial: string, categoria = 'CXS') => ({
  cliente: `C${pedido_jbs}`, destino: '', operacao: 9, pedido_jbs, inst_filial, instrucao: `I${inst_filial}`, placa: 'SKG-0C68', motorista: 'JOAO', transportadora: 'ALFA', produtos: [produto(categoria)],
});
const clone = (numero: string, entregas: unknown[], unidade = 'MZL - MOZARLÂNDIA') => ({ numero, categoria: 'CXS', unidade, entregas });
const montado = (instFilial: string, pedidos: string[]) => ({ instFilial, instrucao: `I${instFilial}`, entregas: pedidos.map((p) => entrega(p, instFilial)) });

const bancoCom = (clones: Array<ReturnType<typeof clone>>) => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE emissor_pedidos_clonagem (numero TEXT, categoria TEXT, criado_em TEXT, payload TEXT, PRIMARY KEY (numero, categoria))');
  for (const c of clones) {
    db.prepare('INSERT INTO emissor_pedidos_clonagem VALUES (?, ?, ?, ?)').run(c.numero, c.categoria, '2026-12-14', JSON.stringify({ ...c, data_entrega: futuro(3), data_embarque: futuro(1) }));
  }
  return db;
};
const agirFalso = (falharEm: string[] = []) => {
  const chamadas: string[] = [];
  return {
    chamadas,
    backup: () => void chamadas.push('backup'),
    sincronizar: async (c: { numero: string }) => void chamadas.push(`sincronizar ${c.numero}`),
    regerar: async (c: { numero: string }) => {
      if (falharEm.includes(c.numero)) throw new Error('PDF fora do ar');
      chamadas.push(`regerar ${c.numero}`);
    },
  };
};
const jbsDo = (db: DatabaseSync, numero: string): string[] =>
  JSON.parse((db.prepare('SELECT payload FROM emissor_pedidos_clonagem WHERE numero = ?').get(numero) as { payload: string }).payload).entregas.map((e: { pedido_jbs: string }) => e.pedido_jbs);

// dois carros: 3877 (Inst. Filial 111) e 3881 (Inst. Filial 222)
const carros = () => [
  clone('3877', [entrega('A', '111'), entrega('B', '111')]),
  clone('3881', [entrega('C', '222')]),
];
const sem = () => {};

test('a primeira leitura só aprende e não mexe nos carros', async () => {
  const db = bancoCom(carros());
  const r = await refazerCarros(db, [montado('111', ['B']), montado('222', ['A', 'C'])], agirFalso(), { avisar: sem });
  assert.deepEqual(r, []);
  assert.deepEqual(jbsDo(db, '3877'), ['A', 'B']);
});

test('o cliente que a instrução não traz mais sai do carro e entra no carro da instrução que o traz', async () => {
  const db = bancoCom(carros());
  const agir = agirFalso();
  await refazerCarros(db, [montado('111', ['A', 'B']), montado('222', ['C'])], agir, { avisar: sem });
  const r = await refazerCarros(db, [montado('111', ['B']), montado('222', ['A', 'C'])], agir, { avisar: sem });
  assert.deepEqual(r.map((x: { situacao: string; pedidoJbs: string }) => [x.situacao, x.pedidoJbs]), [['movida', 'A']]);
  assert.deepEqual({ de: r[0].de.numero, para: r[0].para.numero, cliente: r[0].cliente }, { de: '3877', para: '3881', cliente: 'CA' });
  assert.deepEqual(jbsDo(db, '3877'), ['B']);
  assert.deepEqual(jbsDo(db, '3881'), ['C', 'A']);
  for (const n of ['3877', '3881']) assert.ok(agir.chamadas.includes(`sincronizar ${n}`) && agir.chamadas.includes(`regerar ${n}`));
  const historico = db.prepare("SELECT numero FROM pedidos_atualizados_jbs WHERE campo = 'entrega movida' ORDER BY numero").all() as { numero: string }[];
  assert.deepEqual(historico.map((h) => h.numero), ['3877', '3881']);
});

test('ler de novo a mesma instrução não muda nada nem repete', async () => {
  const db = bancoCom(carros());
  const agir = agirFalso();
  const avisos: unknown[] = [];
  const avisar = (r: unknown) => void avisos.push(r);
  await refazerCarros(db, [montado('111', ['A', 'B']), montado('222', ['C'])], agir, { avisar });
  await refazerCarros(db, [montado('111', ['B']), montado('222', ['A', 'C'])], agir, { avisar });
  const outra = await refazerCarros(db, [montado('111', ['B']), montado('222', ['A', 'C'])], agir, { avisar });
  assert.deepEqual(outra, []);
  assert.equal(avisos.length, 1);
});

test('pedido JBS que continua nas duas instruções fica nos dois carros', async () => {
  const db = bancoCom([clone('3877', [entrega('A', '111'), entrega('B', '111')]), clone('3881', [entrega('A', '222'), entrega('C', '222')])]);
  const agir = agirFalso();
  await refazerCarros(db, [montado('111', ['A', 'B']), montado('222', ['A', 'C'])], agir, { avisar: sem });
  const r = await refazerCarros(db, [montado('111', ['A', 'B', 'D']), montado('222', ['A', 'C'])], agir, { avisar: sem });
  assert.ok(!r.some((x: { situacao: string }) => x.situacao === 'movida'));
  assert.ok(jbsDo(db, '3877').includes('A') && jbsDo(db, '3881').includes('A'));
});

test('sem carro para o destino, o cliente espera no carro antigo e a troca continua detectável', async () => {
  const db = bancoCom(carros());
  const agir = agirFalso();
  await refazerCarros(db, [montado('111', ['A', 'B']), montado('222', ['C'])], agir, { avisar: sem });
  const lidas = [montado('111', ['B']), montado('222', ['C']), montado('999', ['A'])];
  const r = await refazerCarros(db, lidas, agir, { avisar: sem });
  assert.deepEqual(r.map((x: { situacao: string }) => x.situacao), ['aguardando']);
  assert.deepEqual(jbsDo(db, '3877'), ['A', 'B']);
  const de_novo = await refazerCarros(db, lidas, agir, { avisar: sem });
  assert.equal(de_novo[0].situacao, 'aguardando');
});

test('cliente que sumiu de todas as instruções (provável faturado) não gera aviso e fica onde está', async () => {
  const db = bancoCom(carros());
  const agir = agirFalso();
  await refazerCarros(db, [montado('111', ['A', 'B']), montado('222', ['C'])], agir, { avisar: sem });
  const r = await refazerCarros(db, [montado('111', ['B']), montado('222', ['C'])], agir, { avisar: sem });
  assert.deepEqual(r, []);
  assert.deepEqual(jbsDo(db, '3877'), ['A', 'B']);
  assert.deepEqual(trocasRecentes(db), []);
});

test('o que o faturamento confirmou no carro não sai', async () => {
  const db = bancoCom(carros());
  const agir = agirFalso();
  confirmarEntregas(db, [{ pedidoJbs: 'A', instFilial: '111', fonte: 'relatorio' }]);
  await refazerCarros(db, [montado('111', ['A', 'B']), montado('222', ['C'])], agir, { avisar: sem });
  const r = await refazerCarros(db, [montado('111', ['B']), montado('222', ['A', 'C'])], agir, { avisar: sem });
  assert.ok(!r.some((x: { situacao: string }) => x.situacao === 'movida'));
  assert.ok(jbsDo(db, '3877').includes('A'));
});

test('o carro nunca fica sem entregas', async () => {
  const db = bancoCom([clone('3877', [entrega('A', '111')]), clone('3881', [entrega('C', '222')])]);
  const agir = agirFalso();
  await refazerCarros(db, [montado('111', ['A']), montado('222', ['C'])], agir, { avisar: sem });
  const r = await refazerCarros(db, [montado('111', []), montado('222', ['A', 'C'])], agir, { avisar: sem });
  assert.deepEqual(jbsDo(db, '3877'), ['A']);
  assert.ok(r.some((x: { situacao: string }) => x.situacao === 'aviso'));
});

test('pedido da instrução que nenhum carro tem entra no carro dela', async () => {
  const db = bancoCom(carros());
  const agir = agirFalso();
  await refazerCarros(db, [montado('111', ['A', 'B']), montado('222', ['C'])], agir, { avisar: sem });
  const r = await refazerCarros(db, [montado('111', ['A', 'B']), montado('222', ['C', 'D'])], agir, { avisar: sem });
  assert.deepEqual(r.map((x: { situacao: string; pedidoJbs: string }) => [x.situacao, x.pedidoJbs]), [['incluida', 'D']]);
  assert.deepEqual(jbsDo(db, '3881'), ['C', 'D']);
});

test('entrega com produto fora da caixaria nunca sai sozinha', async () => {
  const db = bancoCom([clone('3877', [entrega('A', '111', 'PÇS'), entrega('B', '111')]), clone('3881', [entrega('C', '222')])]);
  const agir = agirFalso();
  await refazerCarros(db, [montado('111', ['A', 'B']), montado('222', ['C'])], agir, { avisar: sem });
  await refazerCarros(db, [montado('111', ['B']), montado('222', ['A', 'C'])], agir, { avisar: sem });
  assert.ok(jbsDo(db, '3877').includes('A'));
});

test('falha ao refazer o PDF deixa o pedido pendente e devolve erro com a mensagem', async () => {
  const db = bancoCom(carros());
  const agir = agirFalso(['3881']);
  await refazerCarros(db, [montado('111', ['A', 'B']), montado('222', ['C'])], agir, { avisar: sem });
  const r = await refazerCarros(db, [montado('111', ['B']), montado('222', ['A', 'C'])], agir, { avisar: sem });
  assert.equal(r[0].situacao, 'erro');
  assert.match(r[0].mensagem, /PDF fora do ar/);
  const pendentes = db.prepare('SELECT numero FROM pedidos_jbs_pendentes').all() as { numero: string }[];
  assert.deepEqual(pendentes.map((p) => p.numero), ['3881']);
});

test('o registro guarda cliente e situação, e aviso igual não se repete', async () => {
  const db = bancoCom(carros());
  const agir = agirFalso();
  await refazerCarros(db, [montado('111', ['A', 'B']), montado('222', ['C'])], agir, { avisar: sem });
  const lidas = [montado('111', ['B']), montado('222', ['C']), montado('999', ['A'])];
  await refazerCarros(db, lidas, agir, { avisar: sem });
  await refazerCarros(db, lidas, agir, { avisar: sem });
  const lista = trocasRecentes(db);
  assert.equal(lista.length, 1);
  assert.deepEqual({ situacao: lista[0].situacao, pedidoJbs: lista[0].pedidoJbs, cliente: lista[0].cliente }, { situacao: 'aguardando', pedidoJbs: 'A', cliente: 'CA' });
});

test('os avisos antigos do "Atualizar o pedido" não viram linhas no painel', async () => {
  const db = bancoCom(carros());
  const agir = agirFalso();
  await refazerCarros(db, [montado('111', ['A', 'B']), montado('222', ['C'])], agir, { avisar: sem });
  const lida = { ...montado('111', ['B']), pedidosDaInstrucao: ['A', 'B', 'Q'] };
  lida.entregas[0].placa = 'XYZ-1X11'; // muda algo, para o carro ser regravado
  const r = await refazerCarros(db, [lida, montado('222', ['C'])], agir, { avisar: sem });
  assert.deepEqual(r, []);
  assert.deepEqual(trocasRecentes(db), []);
});

test('avisoDeTroca escreve o aviso de cada situação', () => {
  const base = { pedidoJbs: '68645472', instFilial: '737477', fonte: 'instrucao', de: { numero: '3877' }, para: { numero: '3881' }, mensagem: '' };
  assert.equal(avisoDeTroca({ ...base, situacao: 'movida' }).titulo, 'Pedido JBS 68645472 mudou de carro');
  assert.match(avisoDeTroca({ ...base, situacao: 'movida' }).mensagem, /Saiu do pedido 3877 e foi para o 3881/);
  assert.match(avisoDeTroca({ ...base, situacao: 'incluida', de: null }).mensagem, /Entrou no pedido 3881/);
  assert.match(avisoDeTroca({ ...base, situacao: 'aguardando', para: null }).mensagem, /Inst\. Filial 737477, que ainda não tem pedido/);
  assert.match(avisoDeTroca({ ...base, situacao: 'erro', mensagem: 'PDF fora do ar' }).mensagem, /PDF fora do ar/);
});
