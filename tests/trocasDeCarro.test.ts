import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const { planejarTrocas, reconciliar, avisoDeTroca, trocasRecentes } = await import('../server/trocasDeCarro.js' as string);

const produto = (categoria = 'CXS') => ({ codigo: '1', descricao: 'P', qtd: 10, unidade: 'kg', peso: 1, preco: 10, prazo: '28 dias', categoria });
const entrega = (pedido_jbs: string | undefined, inst_filial: string, categoria = 'CXS') => ({
  cliente: `C${pedido_jbs}`, destino: '', operacao: 9, pedido_jbs, inst_filial, instrucao: '26382453', placa: 'SKG-0C68', produtos: [produto(categoria)],
});
const clone = (numero: string, entregas: unknown[], unidade = 'MZL - MOZARLÂNDIA', categoria = 'CXS') => ({ numero, categoria, unidade, entregas });
const vazio = () => ({ vistas: new Map<string, string>(), confirmadas: new Map<string, string>() });
const obs = (pedidoJbs: string, instFilial: string, fonte = 'instrucao') => ({ pedidoJbs, instFilial, fonte });

const dois = () => [
  clone('3877', [entrega('68645472', '737292'), entrega('68634171', '737292')]),
  clone('3881', [entrega('68644830', '737477'), entrega('68634226', '737477')]),
];

test('pedido JBS que mudou de Inst. Filial vira troca para o pedido da filial nova', () => {
  const estado = { ...vazio(), vistas: new Map([['68645472', '737292']]) };
  const plano = planejarTrocas(dois(), [obs('68645472', '737477')], estado);
  assert.deepEqual(plano.trocas, [
    { pedidoJbs: '68645472', instFilial: '737477', fonte: 'instrucao', de: { numero: '3877', categoria: 'CXS' }, para: { numero: '3881', categoria: 'CXS' } },
  ]);
});

test('primeira observação só aprende', () => {
  const plano = planejarTrocas(dois(), [obs('68645472', '737477')], vazio());
  assert.deepEqual(plano.trocas, []);
  assert.deepEqual(plano.aprender, [obs('68645472', '737477')]);
});

test('sem pedido da filial nova, para é null', () => {
  const estado = { ...vazio(), vistas: new Map([['68645472', '737292']]) };
  const plano = planejarTrocas(dois(), [obs('68645472', '999999')], estado);
  assert.equal(plano.trocas.length, 1);
  assert.equal(plano.trocas[0].para, null);
});

test('confirmado não se move por fonte provisória e a tentativa vira travada', () => {
  const estado = { vistas: new Map([['68645472', '737292']]), confirmadas: new Map([['68645472', '737292']]) };
  const plano = planejarTrocas(dois(), [obs('68645472', '737477', 'carteira')], estado);
  assert.deepEqual(plano.trocas, []);
  assert.equal(plano.travadas.length, 1);
  assert.equal(plano.travadas[0].pedidoJbs, '68645472');
});

test('relatório age sem histórico e entra em confirmar', () => {
  const plano = planejarTrocas(dois(), [obs('68645472', '737477', 'relatorio')], vazio());
  assert.equal(plano.trocas.length, 1);
  assert.equal(plano.trocas[0].para?.numero, '3881');
  assert.deepEqual(plano.confirmar, [obs('68645472', '737477', 'relatorio')]);
});

test('relatório que concorda com o sistema só confirma', () => {
  const plano = planejarTrocas(dois(), [obs('68645472', '737292', 'relatorio')], vazio());
  assert.deepEqual(plano.trocas, []);
  assert.equal(plano.confirmar.length, 1);
});

test('pedido JBS em duas Inst. Filiais na mesma leitura só avisa', () => {
  const estado = { ...vazio(), vistas: new Map([['68645472', '737292']]) };
  const plano = planejarTrocas(dois(), [obs('68645472', '737477'), obs('68645472', '737292')], estado);
  assert.deepEqual(plano.trocas, []);
  assert.equal(plano.avisos.length, 1);
});

test('entrega sem pedido_jbs ou com produto PÇS nunca se move', () => {
  const clones = [
    clone('3877', [entrega(undefined, '737292'), entrega('1', '737292', 'PÇS'), entrega('2', '737292')]),
    clone('3881', [entrega('3', '737477')]),
  ];
  const estado = { ...vazio(), vistas: new Map([['1', '737292'], ['2', '737292']]) };
  const plano = planejarTrocas(clones, [obs('1', '737477'), obs('2', '737477')], estado);
  assert.deepEqual(plano.trocas.map((t: { pedidoJbs: string }) => t.pedidoJbs), ['2']);
});

test('origem com uma só entrega não troca e avisa', () => {
  const clones = [clone('3877', [entrega('1', '737292')]), clone('3881', [entrega('3', '737477')])];
  const estado = { ...vazio(), vistas: new Map([['1', '737292']]) };
  const plano = planejarTrocas(clones, [obs('1', '737477')], estado);
  assert.deepEqual(plano.trocas, []);
  assert.equal(plano.avisos.length, 1);
});

test('destino precisa ser da mesma unidade', () => {
  const clones = [
    clone('3877', [entrega('1', '737292'), entrega('2', '737292')]),
    clone('3890', [entrega('3', '737477')], 'RED - REDENÇÃO'),
  ];
  const estado = { ...vazio(), vistas: new Map([['1', '737292']]) };
  const plano = planejarTrocas(clones, [obs('1', '737477')], estado);
  assert.equal(plano.trocas[0].para, null);
});

// ---------------------------------------------------------------------------
// reconciliar: grava os pedidos, refaz carga e PDF e avisa
// ---------------------------------------------------------------------------

const futuro = (dias: number) => {
  const d = new Date(Date.now() + dias * 86_400_000);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};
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
const payloadDe = (db: DatabaseSync, numero: string) =>
  JSON.parse((db.prepare('SELECT payload FROM emissor_pedidos_clonagem WHERE numero = ?').get(numero) as { payload: string }).payload);
const jbsDoPedido = (db: DatabaseSync, numero: string) => payloadDe(db, numero).entregas.map((e: { pedido_jbs: string }) => e.pedido_jbs);

test('move a entrega, grava os dois pedidos, refaz carga e PDF dos dois e registra o histórico', async () => {
  const db = bancoCom(dois());
  const agir = agirFalso();
  const avisos: unknown[] = [];
  await reconciliar(db, [obs('68645472', '737292')], agir, { avisar: (r: unknown) => avisos.push(r) }); // aprende
  const resultados = await reconciliar(db, [obs('68645472', '737477')], agir, { avisar: (r: unknown) => avisos.push(r) });
  assert.equal(resultados[0].situacao, 'movida');
  assert.deepEqual(jbsDoPedido(db, '3877'), ['68634171']);
  assert.deepEqual(jbsDoPedido(db, '3881'), ['68644830', '68634226', '68645472']);
  const movida = payloadDe(db, '3881').entregas[2];
  assert.equal(movida.inst_filial, '737477');
  assert.equal(movida.placa, 'SKG-0C68');
  for (const n of ['3877', '3881']) assert.ok(agir.chamadas.includes(`sincronizar ${n}`) && agir.chamadas.includes(`regerar ${n}`));
  const historico = db.prepare("SELECT numero FROM pedidos_atualizados_jbs WHERE campo = 'entrega movida' ORDER BY numero").all() as { numero: string }[];
  assert.deepEqual(historico.map((h) => h.numero), ['3877', '3881']);
  assert.equal(avisos.length, 1);
});

test('rodar a mesma observação duas vezes não muda nada nem avisa de novo', async () => {
  const db = bancoCom(dois());
  const agir = agirFalso();
  const avisos: unknown[] = [];
  const avisar = (r: unknown) => void avisos.push(r);
  await reconciliar(db, [obs('68645472', '737292')], agir, { avisar });
  await reconciliar(db, [obs('68645472', '737477')], agir, { avisar });
  const segunda = await reconciliar(db, [obs('68645472', '737477')], agir, { avisar });
  assert.deepEqual(segunda, []);
  assert.equal(avisos.length, 1);
});

test('sem destino e sem soltar fica aguardando e continua detectável', async () => {
  const db = bancoCom(dois());
  const agir = agirFalso();
  await reconciliar(db, [obs('68645472', '737292')], agir, { avisar: () => {} });
  const r = await reconciliar(db, [obs('68645472', '999999')], agir, { avisar: () => {} });
  assert.equal(r[0].situacao, 'aguardando');
  assert.deepEqual(jbsDoPedido(db, '3877'), ['68645472', '68634171']);
  const de_novo = await reconciliar(db, [obs('68645472', '999999')], agir, { avisar: () => {} });
  assert.equal(de_novo[0].situacao, 'aguardando');
});

test('sem destino com soltarSemDestino tira só da origem', async () => {
  const db = bancoCom(dois());
  const agir = agirFalso();
  await reconciliar(db, [obs('68645472', '737292')], agir, { avisar: () => {} });
  const r = await reconciliar(db, [obs('68645472', '999999')], agir, { avisar: () => {}, soltarSemDestino: true });
  assert.equal(r[0].situacao, 'movida');
  assert.deepEqual(jbsDoPedido(db, '3877'), ['68634171']);
  assert.deepEqual(jbsDoPedido(db, '3881'), ['68644830', '68634226']);
});

test('falha ao refazer o PDF de um dos pedidos deixa pendente e devolve erro com a mensagem', async () => {
  const db = bancoCom(dois());
  const agir = agirFalso(['3881']);
  await reconciliar(db, [obs('68645472', '737292')], agir, { avisar: () => {} });
  const r = await reconciliar(db, [obs('68645472', '737477')], agir, { avisar: () => {} });
  assert.equal(r[0].situacao, 'erro');
  assert.match(r[0].mensagem, /PDF fora do ar/);
  const pendentes = db.prepare('SELECT numero FROM pedidos_jbs_pendentes').all() as { numero: string }[];
  assert.deepEqual(pendentes.map((p) => p.numero), ['3881']);
});

test('confirmado pelo relatório trava: instrução contrária devolve travada e não move', async () => {
  const db = bancoCom(dois());
  const agir = agirFalso();
  await reconciliar(db, [obs('68645472', '737292', 'relatorio')], agir, { avisar: () => {} }); // confirma onde já está
  await reconciliar(db, [obs('68645472', '737292')], agir, { avisar: () => {} }); // aprende
  const r = await reconciliar(db, [obs('68645472', '737477')], agir, { avisar: () => {} });
  assert.equal(r[0].situacao, 'travada');
  assert.deepEqual(jbsDoPedido(db, '3877'), ['68645472', '68634171']);
});

test('o relatório move na hora e confirma', async () => {
  const db = bancoCom(dois());
  const r = await reconciliar(db, [obs('68645472', '737477', 'relatorio')], agirFalso(), { avisar: () => {} });
  assert.equal(r[0].situacao, 'movida');
  assert.deepEqual(jbsDoPedido(db, '3881'), ['68644830', '68634226', '68645472']);
  const confirmada = db.prepare('SELECT inst_filial, fonte FROM entregas_confirmadas WHERE pedido_jbs = ?').get('68645472');
  assert.deepEqual({ ...confirmada }, { inst_filial: '737477', fonte: 'relatorio' });
});

test('avisoDeTroca escreve o aviso de cada situação', () => {
  const base = { pedidoJbs: '68645472', instFilial: '737477', fonte: 'carteira', de: { numero: '3877', categoria: 'CXS' }, para: { numero: '3881', categoria: 'CXS' }, mensagem: '' };
  const movida = avisoDeTroca({ ...base, situacao: 'movida' });
  assert.equal(movida.titulo, 'Pedido JBS 68645472 mudou de carro');
  assert.match(movida.mensagem, /Saiu do pedido 3877 e foi para o 3881 \(carteira\)\. Os dois PDFs foram refeitos\./);
  assert.match(avisoDeTroca({ ...base, situacao: 'travada' }).mensagem, /já confirmado no faturamento no pedido 3877; a instrução nova foi ignorada/);
  assert.match(avisoDeTroca({ ...base, situacao: 'aguardando', para: null }).mensagem, /Inst\. Filial 737477, que ainda não tem pedido/);
  assert.match(avisoDeTroca({ ...base, situacao: 'erro', mensagem: 'PDF fora do ar' }).mensagem, /PDF fora do ar/);
});

test('as trocas ficam registradas com o cliente e a situação, e aguardando não repete', async () => {
  const db = bancoCom(dois());
  const agir = agirFalso();
  await reconciliar(db, [obs('68645472', '737292')], agir, { avisar: () => {} });
  await reconciliar(db, [obs('68645472', '999999')], agir, { avisar: () => {} });
  await reconciliar(db, [obs('68645472', '999999')], agir, { avisar: () => {} });
  let lista = trocasRecentes(db);
  assert.equal(lista.length, 1);
  assert.deepEqual({ pedidoJbs: lista[0].pedidoJbs, cliente: lista[0].cliente, situacao: lista[0].situacao, de: lista[0].de }, { pedidoJbs: '68645472', cliente: 'C68645472', situacao: 'aguardando', de: '3877' });
  await reconciliar(db, [obs('68645472', '737477', 'relatorio')], agir, { avisar: () => {} });
  lista = trocasRecentes(db);
  assert.equal(lista.length, 2);
  assert.equal(lista[0].situacao, 'movida');
  assert.equal(lista[0].para, '3881');
});
