import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, test } from 'node:test';

process.env.TZ = 'America/Sao_Paulo';
const maps = await import('../server/cargas/previsaoMaps.js');

const NOTAS = [{ emissao: '2026-12-02T10:00:00-03:00', situacao: 'autorizada' }];
const pedidoBase = (extra: Record<string, unknown> = {}) => ({
  id: 'o1',
  route: 'ATO',
  shipDate: '2026-12-02',
  deliveryDate: '2026-12-05',
  deliveries: [
    { seq: 1, city: 'Natal', uf: 'RN' },
    { seq: 2, city: 'Mossoro', uf: 'RN' },
  ],
  ...extra,
});

function ambiente(opcoes: { chave?: string; teto?: number; status?: number } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE cad_unidades (sigla TEXT, nome TEXT, cidade TEXT, uf TEXT)");
  db.prepare('INSERT INTO cad_unidades VALUES (?, ?, ?, ?)').run('ATO', 'ARAGUAINA', 'ARAGUAINA', 'TO');
  maps.prepararPrevisaoMaps(db);
  const corpos: string[] = [];
  const buscar = async (_url: string, init: { body: string }) => {
    corpos.push(init.body);
    const n = (JSON.parse(init.body).intermediates?.length ?? 0) + 1;
    const status = opcoes.status ?? 200;
    return { ok: status < 400, status, json: async () => ({ routes: [{ legs: Array.from({ length: n }, () => ({ duration: '600s', distanceMeters: 10000 })) }] }) };
  };
  const deps = {
    db,
    chave: opcoes.chave ?? 'k',
    buscar,
    agora: () => new Date('2026-12-09T12:00:00-03:00'),
    notasDoPedido: () => NOTAS,
    teto: opcoes.teto ?? 100,
  };
  return { db, deps, corpos };
}

beforeEach(() => maps.reiniciarPrevisaoMaps());

test('calcula uma vez, guarda e não repete sem mudança nos dados', async () => {
  const { db, deps, corpos } = ambiente();
  assert.equal(await maps.calcularPedido(pedidoBase(), deps), 'calculado');
  const assinatura = maps.assinaturaDoPedido({ cidade: 'ARAGUAINA', uf: 'TO' }, [{ cidade: 'Natal', uf: 'RN' }, { cidade: 'Mossoro', uf: 'RN' }]);
  assert.deepEqual(maps.lerPrevisaoMaps(db, 'o1', assinatura), { saida: '2026-12-02T10:00', trechos: [{ segundos: 600, metros: 10000 }, { segundos: 600, metros: 10000 }] });
  assert.equal(await maps.calcularPedido(pedidoBase(), deps), 'atual');
  assert.equal(corpos.length, 1);
  assert.equal(maps.situacaoPrevisaoMaps(db, deps).consultasHoje, 1);
});

test('recalcula quando as paradas ou a saída mudam; assinatura velha não é lida', async () => {
  const { db, deps, corpos } = ambiente();
  await maps.calcularPedido(pedidoBase(), deps);
  const outras = pedidoBase({ deliveries: [{ seq: 1, city: 'Natal', uf: 'RN' }] });
  assert.equal(await maps.calcularPedido(outras, deps), 'calculado');
  assert.equal(maps.lerPrevisaoMaps(db, 'o1', 'outra-assinatura'), null);
  const comOutraSaida = { ...deps, notasDoPedido: () => [{ emissao: '2026-12-02T08:00:00-03:00', situacao: 'autorizada' }] };
  assert.equal(await maps.calcularPedido(outras, comOutraSaida), 'calculado');
  assert.equal(corpos.length, 3);
});

test('sem chave não consulta; erro fatal pára o serviço', async () => {
  const semChave = ambiente({ chave: '' });
  assert.equal(await maps.calcularPedido(pedidoBase(), semChave.deps), 'erro');
  assert.equal(semChave.corpos.length, 0);

  const bloqueado = ambiente({ status: 403 });
  assert.equal(await maps.calcularPedido(pedidoBase(), bloqueado.deps), 'erro');
  assert.equal(await maps.calcularPedido(pedidoBase({ id: 'o2' }), bloqueado.deps), 'parado');
  assert.equal(bloqueado.corpos.length, 1);
  const situacao = maps.situacaoPrevisaoMaps(bloqueado.db, bloqueado.deps);
  assert.equal(situacao.parado, true);
  assert.ok(situacao.ultimoErro);
});

test('o teto diário limita as consultas', async () => {
  const { deps, corpos } = ambiente({ teto: 1 });
  assert.equal(await maps.calcularPedido(pedidoBase(), deps), 'calculado');
  assert.equal(await maps.calcularPedido(pedidoBase({ id: 'o2' }), deps), 'teto');
  assert.equal(corpos.length, 1);
});

test('sem nota válida ou sem unidade conhecida não consulta', async () => {
  const { deps, corpos } = ambiente();
  assert.equal(await maps.calcularPedido(pedidoBase(), { ...deps, notasDoPedido: () => [] }), 'sem-saida');
  assert.equal(await maps.calcularPedido(pedidoBase({ route: 'ZZZ' }), deps), 'sem-origem');
  assert.equal(corpos.length, 0);
});

test('nada que vai ao Google identifica pedido, cliente ou nota', async () => {
  const { deps, corpos } = ambiente();
  await maps.calcularPedido(pedidoBase({ id: 'pedido-secreto-123' }), deps);
  assert.ok(!corpos[0].includes('pedido-secreto-123'));
  assert.ok(!corpos[0].includes('autorizada'));
});

test('recalcularPendentes nunca lança, mesmo com a rede falhando', async () => {
  const { db, deps } = ambiente();
  db.exec('CREATE TABLE orders (id TEXT, type TEXT, route TEXT, ship_date TEXT, delivery_date TEXT, delivery_date_override TEXT)');
  db.exec('CREATE TABLE deliveries (order_id TEXT, seq INTEGER, city TEXT, uf TEXT)');
  db.prepare("INSERT INTO orders (id, type, route, ship_date, delivery_date) VALUES ('o1','CXS','ATO','2026-12-08','2026-12-10')").run();
  db.prepare("INSERT INTO deliveries VALUES ('o1',1,'Natal','RN')").run();
  const quebrada = { ...deps, buscar: async () => { throw new Error('rede caiu'); } };
  const resumo = await maps.recalcularPendentes(quebrada, { janelaDias: 30, hoje: '2026-12-09' });
  assert.deepEqual(resumo, { calculados: 0, ignorados: 1 });
});

test('falha do Google num carro não é repetida a cada sincronização', async () => {
  const { deps, corpos } = ambiente({ status: 500 });
  assert.equal(await maps.calcularPedido(pedidoBase(), deps), 'erro');
  assert.equal(await maps.calcularPedido(pedidoBase(), deps), 'erro');
  assert.equal(corpos.length, 1, 'a segunda tentativa espera, sem nova consulta');
  const outras = pedidoBase({ deliveries: [{ seq: 1, city: 'Natal', uf: 'RN' }] });
  assert.equal(await maps.calcularPedido(outras, deps), 'erro');
  assert.equal(corpos.length, 2, 'paradas diferentes são uma consulta nova');
});

test('erro 400 de um carro não pára o serviço para os outros', async () => {
  const { deps, corpos, db } = ambiente({ status: 400 });
  assert.equal(await maps.calcularPedido(pedidoBase(), deps), 'erro');
  assert.equal(maps.situacaoPrevisaoMaps(db, deps).parado, false);
  assert.equal(await maps.calcularPedido(pedidoBase({ id: 'o2' }), deps), 'erro');
  assert.equal(corpos.length, 2);
});

test('duas sincronizações ao mesmo tempo não consultam o mesmo carro duas vezes', async () => {
  const { db, deps, corpos } = ambiente();
  db.exec('CREATE TABLE orders (id TEXT, type TEXT, route TEXT, ship_date TEXT, delivery_date TEXT, delivery_date_override TEXT)');
  db.exec('CREATE TABLE deliveries (order_id TEXT, seq INTEGER, city TEXT, uf TEXT)');
  db.prepare("INSERT INTO orders (id, type, route, ship_date, delivery_date) VALUES ('o1','CXS','ATO','2026-12-02','2026-12-10')").run();
  db.prepare("INSERT INTO deliveries VALUES ('o1',1,'Natal','RN')").run();
  const lenta = { ...deps, buscar: async (url: string, init: { body: string }) => { await new Promise((ok) => setTimeout(ok, 30)); return deps.buscar(url, init); } };
  const [a, b] = await Promise.all([
    maps.recalcularPendentes(lenta, { janelaDias: 30, hoje: '2026-12-09' }),
    maps.recalcularPendentes(lenta, { janelaDias: 30, hoje: '2026-12-09' }),
  ]);
  assert.equal(corpos.length, 1);
  assert.equal(a.calculados + b.calculados, 1);
});
