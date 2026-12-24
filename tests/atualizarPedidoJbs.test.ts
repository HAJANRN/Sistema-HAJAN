import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const { aplicarMontadoAoClone, atualizarPedidoComMontado } = await import('../server/emissor/atualizarPedidoJbs.js' as string);

const amanha = new Date(Date.now() + 5 * 86_400_000);
const br = (d: Date) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
const produto = (codigo: string, qtd: number, preco = 10) => ({ codigo, descricao: `PROD ${codigo}`, qtd, unidade: 'kg', peso: 1, preco, prazo: '28 dias' });

const clone = () => ({
  numero: '3878',
  categoria: 'CXS',
  unidade: 'RED - REDENÇÃO',
  data_embarque: br(amanha),
  data_entrega: br(new Date(amanha.getTime() + 3 * 86_400_000)),
  entregas: [
    { cliente: 'A (1)', destino: '', operacao: 9, pedido_jbs: '1', inst_filial: '500001', placa: 'AAA-1A11', motorista: 'JOAO', transportadora: 'ALFA', produtos: [produto('100', 10)] },
  ],
});
const montado = (over: Record<string, unknown> = {}) => ({
  instFilial: '500009',
  unidade: 'RED - REDENÇÃO',
  data_embarque: clone().data_embarque,
  data_entrega: clone().data_entrega,
  entregas: [
    { cliente: 'A (1)', destino: '', operacao: 9, pedido_jbs: '1', inst_filial: '500009', placa: 'BBB-2B22', motorista: 'JOAO', transportadora: 'ALFA', produtos: [produto('100', 10)] },
  ],
  ...over,
});

test('aplica Inst. Filial nova, placa, datas e unidade sem tocar no resto', () => {
  const { clone: novo, trocas } = aplicarMontadoAoClone(
    clone(),
    montado({ data_embarque: '30/12/2030', data_entrega: '02/01/2031', unidade: 'DMT - OUTRA' }),
  );
  assert.equal(novo.entregas[0].inst_filial, '500009');
  assert.equal(novo.entregas[0].placa, 'BBB-2B22');
  assert.equal(novo.entregas[0].motorista, 'JOAO');
  assert.equal(novo.data_embarque, '30/12/2030');
  assert.equal(novo.data_entrega, '02/01/2031');
  assert.equal(novo.unidade, 'DMT - OUTRA');
  assert.ok(trocas.some((t: { campo: string }) => t.campo === 'Inst. Filial'));
});

test('produto com quantidade ou preço novo substitui os da entrega; igual não mexe', () => {
  const m = montado();
  m.entregas[0].produtos = [produto('100', 12), produto('200', 5)];
  const { clone: novo } = aplicarMontadoAoClone(clone(), m);
  assert.deepEqual(novo.entregas[0].produtos.map((p: { codigo: string; qtd: number }) => [p.codigo, p.qtd]), [['100', 12], ['200', 5]]);
  const { trocas } = aplicarMontadoAoClone(clone(), montado({ entregas: [{ ...montado().entregas[0], placa: 'AAA-1A11', inst_filial: '500001' }] }));
  assert.deepEqual(trocas, []);
});

test('entrega nova entra no fim; entrega que saiu da instrução só vira aviso', () => {
  const nova = { cliente: 'B (2)', destino: '', operacao: 9, pedido_jbs: '2', inst_filial: '500009', produtos: [produto('300', 4)] };
  const { clone: novo, trocas } = aplicarMontadoAoClone(clone(), montado({ entregas: [...montado().entregas, nova] }));
  assert.equal(novo.entregas.length, 2);
  assert.equal(novo.entregas[1].pedido_jbs, '2');
  assert.ok(trocas.some((t: { campo: string }) => t.campo === 'entrega incluída'));

  const { clone: sem, avisos } = aplicarMontadoAoClone(
    { ...clone(), entregas: [...clone().entregas, { ...clone().entregas[0], pedido_jbs: '7' }] },
    montado({ instFilial: '500001', entregas: [{ ...montado().entregas[0], inst_filial: '500001' }] }),
  );
  assert.equal(sem.entregas.length, 2);
  assert.match(avisos[0], /pedido JBS 7 continua no pedido/);
});

test('pedido com entregas de outra instrução não tem data nem local trocados', () => {
  const dois = { ...clone(), entregas: [...clone().entregas, { ...clone().entregas[0], pedido_jbs: '8', inst_filial: '500002' }] };
  const { clone: novo, avisos } = aplicarMontadoAoClone(dois, montado({ instFilial: '500001', data_embarque: '30/12/2030', unidade: 'DMT - OUTRA', entregas: [{ ...montado().entregas[0], inst_filial: '500001' }] }));
  assert.equal(novo.data_embarque, dois.data_embarque);
  assert.equal(novo.unidade, dois.unidade);
  assert.match(avisos.join(' '), /entregas de outras instruções/);
});

test('pedido JBS que já está em outro pedido em andamento não é incluído de novo', () => {
  const nova = { cliente: 'B (2)', destino: '', operacao: 9, pedido_jbs: '2', inst_filial: '500009', produtos: [produto('300', 4)] };
  const { clone: novo, avisos } = aplicarMontadoAoClone(clone(), montado({ entregas: [...montado().entregas, nova] }), new Set(['2']));
  assert.equal(novo.entregas.length, 1);
  assert.match(avisos.join(' '), /pedido JBS 2 já está em outro pedido/);
});

function banco() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE emissor_pedidos_clonagem (numero TEXT, categoria TEXT, criado_em TEXT, payload TEXT, PRIMARY KEY (numero, categoria))');
  db.exec('CREATE TABLE emissor_pedidos_semana (numero TEXT, categoria TEXT, sigla TEXT, data_embarque TEXT, data_entrega TEXT, criado_em TEXT, linhas TEXT)');
  db.exec('CREATE TABLE emissor_produtos (codigo TEXT, categoria TEXT)');
  db.exec('CREATE TABLE emissor_clientes (nome_formatado TEXT, cidade TEXT, uf TEXT)');
  db.prepare('INSERT INTO emissor_produtos VALUES (?, ?)').run('100', 'CXS');
  db.prepare('INSERT INTO emissor_pedidos_clonagem VALUES (?, ?, ?, ?)').run('3878', 'CXS', 'x', JSON.stringify(clone()));
  db.prepare('INSERT INTO emissor_pedidos_semana VALUES (?, ?, ?, ?, ?, ?, ?)').run('3878', 'CXS', 'RED', '2030-01-01', '2030-01-04', 'x', '[]');
  return db;
}
const agente = (falha = false) => {
  const chamadas: string[] = [];
  return {
    chamadas,
    backup: () => chamadas.push('backup'),
    sincronizar: async () => chamadas.push('sincronizar'),
    regerar: async () => {
      if (falha) throw new Error('sem pasta');
      chamadas.push('regerar');
    },
  };
};

test('atualiza clone, resumo semanal, carga e PDF e guarda o histórico', async () => {
  const db = banco();
  const agir = agente();
  const r = await atualizarPedidoComMontado(db, '3878', montado({ data_embarque: '30/12/2030' }), agir);
  assert.ok(r.trocas.length >= 3);
  assert.deepEqual(agir.chamadas, ['backup', 'sincronizar', 'regerar']);
  const gravado = JSON.parse((db.prepare('SELECT payload FROM emissor_pedidos_clonagem').get() as { payload: string }).payload);
  assert.equal(gravado.entregas[0].inst_filial, '500009');
  const semana = db.prepare('SELECT data_embarque, linhas FROM emissor_pedidos_semana').get() as { data_embarque: string; linhas: string };
  assert.equal(semana.data_embarque, '2030-12-30');
  assert.equal(JSON.parse(semana.linhas).length, 1);
  assert.ok((db.prepare("SELECT COUNT(*) c FROM pedidos_atualizados_jbs WHERE resultado = 'atualizado'").get() as { c: number }).c >= 3);
});

test('pedido de outra instrução, inexistente ou sem mudança não é alterado', async () => {
  const db = banco();
  await assert.rejects(atualizarPedidoComMontado(db, '9999', montado(), agente()), /não está em andamento/);
  await assert.rejects(
    atualizarPedidoComMontado(db, '3878', montado({ instFilial: '1', entregas: [{ ...montado().entregas[0], pedido_jbs: '77' }] }), agente()),
    /não tem a Inst\. Filial nem os pedidos JBS/,
  );
  const agir = agente();
  const r = await atualizarPedidoComMontado(db, '3878', montado({ instFilial: '500001', entregas: [{ ...montado().entregas[0], inst_filial: '500001', placa: 'AAA-1A11' }] }), agir);
  assert.deepEqual(r.trocas, []);
  assert.deepEqual(agir.chamadas, []);
});

test('falha ao refazer o PDF avisa, mantém o pedido gravado e deixa pendente para a próxima rodada', async () => {
  const db = banco();
  const r = await atualizarPedidoComMontado(db, '3878', montado(), agente(true));
  assert.match(r.avisos.join(' '), /carga ou o PDF não/);
  assert.equal((db.prepare('SELECT COUNT(*) c FROM pedidos_jbs_pendentes').get() as { c: number }).c, 1);
  assert.match((db.prepare('SELECT resultado FROM pedidos_atualizados_jbs').get() as { resultado: string }).resultado, /erro: sem pasta/);
});

test('datas de um pedido com outra instrução só são gravadas com a confirmação', async () => {
  const db = banco();
  const dois = clone();
  dois.entregas.push({ ...dois.entregas[0], pedido_jbs: '9', inst_filial: '600000' });
  db.prepare('UPDATE emissor_pedidos_clonagem SET payload = ?').run(JSON.stringify(dois));
  const novo = montado({ data_embarque: '30/12/2030' });
  const gravada = () => JSON.parse((db.prepare('SELECT payload FROM emissor_pedidos_clonagem').get() as { payload: string }).payload).data_embarque;

  await atualizarPedidoComMontado(db, '3878', novo, agente());
  assert.equal(gravada(), dois.data_embarque);

  await atualizarPedidoComMontado(db, '3878', novo, agente(), undefined, { datasDoPedidoTodo: true });
  assert.equal(gravada(), '30/12/2030');
});
