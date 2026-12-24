import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import XLSX from 'xlsx';
import { montarApi, tirarCartoesSemInstrucao } from './helpers.ts';

const api = await montarApi();
after(() => api.fechar());

const cargas = await import('../server/cargas/gestaoCargas.js' as string);
const doPedido = await import('../server/cargas/cargaDoPedido.js' as string);
const banco = await import('../server/emissor/emissorBanco.js' as string);
const { ingestFile } = await import('../server/base/importer.js' as string);
const { forgetFile, listOrders, updateOrderFields } = await import('../server/base/store.js' as string);

const hoje = new Date().toLocaleDateString('sv-SE');
const produto = (categoria: string) => ({ codigo: `T-${categoria}`, descricao: 'TESTE', qtd: 100, unidade: 'kg', peso: 1, preco: 5, prazo: '7', categoria });
const corpo = (numero: string, over: Record<string, unknown> = {}) => ({
  numero,
  atencao: 'x',
  local: 'Natal',
  unidade: 'MRB - MARABÁ',
  dataEmissao: hoje,
  dataEmbarque: hoje,
  dataEntrega: hoje,
  entregas: [{ cliente: 'LOJA UM (123)', operacao: 9, destino: '', produtos: [produto('PÇS')] }],
  ...over,
});
const consultar = (sql: string, ...valores: (string | number)[]) => {
  const db = new DatabaseSync(api.db, { readOnly: true });
  try {
    return (db.prepare(sql).all(...valores) as Record<string, unknown>[]).map((l) => ({ ...l }));
  } finally {
    db.close();
  }
};
const cargasDe = (numero: number) => consultar('SELECT id FROM orders WHERE number = ? ORDER BY id', numero).map((l) => l.id);
const entregas = (id: string) => consultar('SELECT seq, name, status, weight_kg FROM deliveries WHERE order_id = ? ORDER BY seq', id);
const marcarEntregue = (id: string) => {
  const db = new DatabaseSync(api.db);
  db.prepare("UPDATE deliveries SET status = 'entregue' WHERE order_id = ?").run(id);
  db.close();
};
const gerar = async (numero: string, over: Record<string, unknown> = {}) => {
  const resposta = await api.post('/api/emissor/pedidos', corpo(numero, over));
  assert.equal(resposta.status, 200);
  return resposta.json();
};
const gestao = (metodo: string, rota: string, dados?: unknown) =>
  fetch(`${api.url}/api/gestao${rota}`, { method: metodo, headers: { 'Content-Type': 'application/json' }, body: dados ? JSON.stringify(dados) : undefined });
const planilha = (numero: number, revisao = 'R0', rota = 'MRB') => {
  const pasta = fs.mkdtempSync(path.join(api.dir, 'planilha-'));
  const arquivo = path.join(pasta, `2026-12- 2 Pedido HAJAN PÇS nº${numero} - ${revisao} ${rota}.xlsx`);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[`Pedido HAJAN PÇS nº ${numero} - ${revisao} ${rota}`], [1, 'NOME DA PLANILHA', 10]]), 'P');
  XLSX.writeFile(wb, arquivo);
  return arquivo;
};

test('pedido gerado entra em Cargas com as entregas', async () => {
  const resposta = await gerar('55001');
  // o pedido de teste não tem instrução da JBS: só esse aviso é esperado
  assert.deepEqual(resposta.avisos.filter((aviso: string) => !/sem a instrução/.test(aviso)), []);
  assert.deepEqual(cargasDe(55001), ['pcs-55001-r0-mrb']);
  assert.deepEqual(entregas('pcs-55001-r0-mrb'), [{ seq: 1, name: 'LOJA UM', status: 'pendente', weight_kg: 100 }]);
});

test('pedido com PÇS e CXS vira uma carga de cada', async () => {
  await gerar('55002', { entregas: [{ cliente: 'LOJA UM (123)', operacao: 9, destino: '', produtos: [produto('PÇS'), produto('CXS')] }] });
  assert.deepEqual(cargasDe(55002), ['cxs-55002-r0-mrb', 'pcs-55002-r0-mrb']);
});

test('substituir atualiza a carga e mantém o status', async () => {
  marcarEntregue('pcs-55001-r0-mrb');
  await gerar('55001', { substituir: true, unidade: 'AFT - ALTA FLORESTA' });
  assert.deepEqual(cargasDe(55001), ['pcs-55001-r0-aft']);
  assert.equal(entregas('pcs-55001-r0-aft')[0].status, 'entregue');
});

test('renumerar e excluir no Histórico levam a carga junto', async () => {
  assert.equal((await gestao('PATCH', '/emitidos/55001', { numero: '55003' })).status, 200);
  assert.deepEqual(cargasDe(55001), []);
  assert.deepEqual(cargasDe(55003), ['pcs-55003-r0-aft']);
  assert.equal(entregas('pcs-55003-r0-aft')[0].status, 'entregue');
  assert.equal((await gestao('DELETE', '/emitidos/55003')).status, 200);
  assert.deepEqual(cargasDe(55003), []);
});

test('a planilha do mesmo pedido assume a carga, mesmo com outra revisão', async () => {
  await gerar('55004');
  marcarEntregue('pcs-55004-r0-mrb');
  await ingestFile(planilha(55004, 'R1'), 'xlsx', { force: true });
  assert.deepEqual(cargasDe(55004), ['pcs-55004-r1-mrb']);
  const [primeira] = entregas('pcs-55004-r1-mrb');
  assert.equal(primeira.name, 'NOME DA PLANILHA');
  assert.equal(primeira.status, 'entregue');
});

const sql = (comando: string) => {
  const db = new DatabaseSync(api.db);
  db.exec(comando);
  db.close();
};
/** Pedido gerado cuja carga depois veio da planilha do S: (e é ela que está em Cargas). */
const comPlanilha = async (numero: string, revisao = 'R1') => {
  await gerar(numero);
  const arquivo = planilha(Number(numero), revisao);
  await ingestFile(arquivo, 'xlsx', { force: true });
  return arquivo;
};

test('ajuste manual da data-base sobrevive à reimportação da planilha', async () => {
  const arquivo = await comPlanilha('55034');
  const id = 'pcs-55034-r1-mrb';
  const data = '2026-12-21';
  assert.equal(updateOrderFields(id, { deliveryDate: data }, 'teste')?.deliveryDate, data);
  assert.equal(listOrders({ from: data, to: data }).find((order: { id: string }) => order.id === id)?.deliveryDate, data);
  assert.equal(
    consultar('SELECT delivery_date_override FROM orders WHERE id = ?', id)[0]
      .delivery_date_override,
    data,
  );

  await ingestFile(arquivo, 'xlsx', { force: true });

  assert.equal(
    consultar('SELECT delivery_date_override FROM orders WHERE id = ?', id)[0]
      .delivery_date_override,
    data,
  );
  assert.equal(listOrders({ from: data, to: data }).find((order: { id: string }) => order.id === id)?.deliveryDate, data);
});

const nomes = (id: string) => entregas(id).map((e) => e.name);
const substituir = (numero: string, over: Record<string, unknown> = {}) => gerar(numero, { substituir: true, ...over });
const comQtd = (qtd: number) => ({ entregas: [{ cliente: 'LOJA UM (123)', operacao: 9, destino: '', produtos: [{ ...produto('PÇS'), qtd }] }] });
const maisNovo = (arquivo: string) => {
  const depois = new Date(Date.now() + 60_000);
  fs.utimesSync(arquivo, depois, depois);
};

test('substituir o pedido no site atualiza o cartão da planilha, sem trocar o cartão', async () => {
  const arquivo = await comPlanilha('55014');
  marcarEntregue('pcs-55014-r1-mrb');
  sql("UPDATE orders SET total_kg = 999, pdf_file = 'antigo.pdf' WHERE number = 55014");
  const resposta = await substituir('55014');
  // o pedido de teste não tem instrução da JBS: só esse aviso é esperado
  assert.deepEqual(resposta.avisos.filter((aviso: string) => !/sem a instrução/.test(aviso)), []);
  assert.deepEqual(cargasDe(55014), ['pcs-55014-r1-mrb']);
  assert.deepEqual(entregas('pcs-55014-r1-mrb'), [{ seq: 1, name: 'LOJA UM', status: 'entregue', weight_kg: 100 }]);
  assert.deepEqual(consultar('SELECT revision, total_kg, pdf_file FROM orders WHERE number = 55014'), [
    { revision: 'R1', total_kg: 100, pdf_file: null },
  ]);
  // a planilha e o PDF parados não desfazem: nem relidos, nem no "reimportar tudo", nem esquecidos
  await ingestFile(arquivo, 'xlsx');
  await ingestFile(arquivo, 'xlsx', { force: true });
  forgetFile(arquivo);
  await ingestFile(arquivo, 'xlsx');
  const pdf = path.join(path.dirname(arquivo), 'Pedido HAJAN PÇS nº 55014 - R1 MRB.pdf');
  fs.writeFileSync(pdf, 'PDF do pedido antigo');
  assert.equal(await ingestFile(pdf, 'pdf', { force: true }), 'skipped');
  assert.deepEqual(nomes('pcs-55014-r1-mrb'), ['LOJA UM']);
  // substituir de novo continua valendo
  await substituir('55014', comQtd(150));
  assert.equal(consultar('SELECT total_kg FROM orders WHERE number = 55014')[0].total_kg, 150);
  // planilha alterada no S: volta a mandar
  maisNovo(arquivo);
  await ingestFile(arquivo, 'xlsx');
  assert.deepEqual(nomes('pcs-55014-r1-mrb'), ['NOME DA PLANILHA']);
  // com os pesos dela, não os que o site tinha escrito
  assert.notEqual(entregas('pcs-55014-r1-mrb')[0].weight_kg, 150);
});

test('só o cartão da mesma unidade e época muda; os outros ficam', async () => {
  await comPlanilha('55015');
  await ingestFile(planilha(55015, 'R1', 'AFT'), 'xlsx', { force: true });
  await substituir('55015');
  assert.deepEqual(nomes('pcs-55015-r1-aft'), ['NOME DA PLANILHA']);
  assert.deepEqual(nomes('pcs-55015-r1-mrb'), ['LOJA UM']);

  await comPlanilha('55016');
  sql("UPDATE orders SET delivery_date = '2024-01-10' WHERE number = 55016");
  assert.match((await substituir('55016')).avisos.join(), /planilha/);
  assert.deepEqual(nomes('pcs-55016-r1-mrb'), ['NOME DA PLANILHA']);
});

test('com duas revisões em Cargas, só a mais nova é atualizada', async () => {
  await comPlanilha('55017', 'R2');
  await ingestFile(planilha(55017, 'R10'), 'xlsx', { force: true });
  await substituir('55017');
  assert.deepEqual(cargasDe(55017), ['pcs-55017-r10-mrb', 'pcs-55017-r2-mrb']);
  assert.deepEqual(nomes('pcs-55017-r10-mrb'), ['LOJA UM']);
  assert.deepEqual(nomes('pcs-55017-r2-mrb'), ['NOME DA PLANILHA']);
});

test('o cartão atualizado continua sendo o da planilha: excluir e renumerar valem', async () => {
  const arquivo = await comPlanilha('55018');
  await substituir('55018');
  cargas.excluirCarga('pcs-55018-r1-mrb');
  await ingestFile(arquivo, 'xlsx', { force: true });
  assert.deepEqual(cargasDe(55018), []);

  const outra = await comPlanilha('55019');
  await substituir('55019');
  cargas.renumerarCarga('pcs-55019-r1-mrb', '55020');
  await ingestFile(outra, 'xlsx', { force: true });
  assert.deepEqual(cargasDe(55019), []);
  assert.deepEqual(cargasDe(55020), ['pcs-55020-r1-mrb']);
});

test('excluir ou renumerar no Histórico não mexe no cartão atualizado', async () => {
  await comPlanilha('55021');
  await substituir('55021');
  marcarEntregue('pcs-55021-r1-mrb');
  doPedido.renumerarCargasDoPedido(banco.gravar(), 55021, 55022);
  doPedido.removerCargasDoPedido(banco.gravar(), 55021);
  assert.deepEqual(cargasDe(55021), ['pcs-55021-r1-mrb']);
  assert.equal(entregas('pcs-55021-r1-mrb')[0].status, 'entregue');
});

test('cartão de planilha excluído ou renumerado não volta quando o servidor sobe nem ao substituir', async () => {
  await comPlanilha('55030');
  cargas.excluirCarga('pcs-55030-r1-mrb');
  doPedido.trazerPedidosGerados(banco.gravar());
  await substituir('55030');
  assert.deepEqual(cargasDe(55030), []);

  await comPlanilha('55031');
  cargas.renumerarCarga('pcs-55031-r1-mrb', '55032');
  doPedido.trazerPedidosGerados(banco.gravar());
  await substituir('55031');
  assert.deepEqual(cargasDe(55031), []);
  assert.deepEqual(cargasDe(55032), ['pcs-55032-r1-mrb']);
});

test('exclusão antiga de um número repetido não impede o pedido de hoje', async () => {
  await comPlanilha('55033');
  cargas.excluirCarga('pcs-55033-r1-mrb');
  sql("UPDATE pedidos_ajustes SET alterado_em = '2024-01-10T12:00:00.000Z' WHERE id_planilha = 'pcs-55033-r1-mrb'");
  doPedido.trazerPedidosGerados(banco.gravar());
  assert.deepEqual(cargasDe(55033), ['pcs-55033-r0-mrb']);
});

test('substituir o pedido continua atualizando o cartão do site renumerado em Cargas', async () => {
  await gerar('55034');
  cargas.renumerarCarga('pcs-55034-r0-mrb', '55035');
  await substituir('55034', comQtd(150));
  assert.deepEqual(cargasDe(55034), []);
  assert.equal(entregas('pcs-55035-r0-mrb')[0].weight_kg, 150);
});

test('entrega sem peso não apaga o total do cartão', async () => {
  await comPlanilha('55023');
  sql('UPDATE orders SET total_kg = 999 WHERE number = 55023');
  // produto em caixa sem peso (clone antigo): a carga não sabe o peso da entrega
  doPedido.sincronizarCargas(
    banco.gravar(),
    { numero: '55023', unidade: 'MRB - MARABÁ', data_entrega: hoje, entregas: [{ cliente: 'LOJA UM (123)', operacao: 9, produtos: [{ codigo: 'T-PÇS', qtd: 2, unidade: 'cx' }] }] },
    { assumirPlanilha: true },
  );
  assert.equal(entregas('pcs-55023-r1-mrb')[0].weight_kg, null);
  assert.equal(consultar('SELECT total_kg FROM orders WHERE number = 55023')[0].total_kg, 999);
});

test('pedidos gerados antes entram quando o servidor sobe, uma vez só', async () => {
  await gerar('55005');
  const db = new DatabaseSync(api.db);
  db.prepare('DELETE FROM orders WHERE number = 55005').run();
  db.close();
  doPedido.trazerPedidosGerados(banco.gravar());
  doPedido.trazerPedidosGerados(banco.gravar());
  assert.deepEqual(cargasDe(55005), ['pcs-55005-r0-mrb']);
});

test('carga excluída em Cargas não volta quando o servidor sobe', async () => {
  cargas.excluirCarga('pcs-55005-r0-mrb');
  doPedido.trazerPedidosGerados(banco.gravar());
  assert.deepEqual(cargasDe(55005), []);
});

test('carga renumerada em Cargas não é recriada com o número antigo', async () => {
  await gerar('55006');
  cargas.renumerarCarga('pcs-55006-r0-mrb', '55007');
  doPedido.trazerPedidosGerados(banco.gravar());
  assert.deepEqual(cargasDe(55006), []);
  assert.deepEqual(cargasDe(55007), ['pcs-55007-r0-mrb']);
});

test('pedido de caixaria nunca vira carga de PÇS', async () => {
  const { cargasDoPedido: montar } = await import('../server/cargas/cargaDoPedido.js' as string);
  const cargas = montar(
    {
      numero: '3845',
      categoria: 'CXS',
      unidade: 'LIF - Desossa - Lins',
      data_entrega: '20/12/2026',
      entregas: [
        { cliente: 'ESC JBS - Kassius (0)', produtos: [] },
        { cliente: 'LOJA UM', produtos: [{ codigo: 'sem-cadastro', qtd: 1, unidade: 'cx', peso: 20 }] },
      ],
    },
    { categorias: new Map(), clientes: new Map() },
  );
  assert.deepEqual(cargas.map((c: { type: string; deliveries: unknown[] }) => [c.type, c.deliveries.length]), [['CXS', 2]]);
});

test('gerar de novo um pedido de caixaria traz o cartão excluído; o servidor subir não traz', async () => {
  tirarCartoesSemInstrucao(api.db); // cartões de testes anteriores sem instrução disparariam o aviso de cartão parecido
  const caixaria = { entregas: [{ cliente: 'LOJA UM (123)', operacao: 9, destino: '', produtos: [produto('CXS')] }] };
  await gerar('55040', caixaria);
  cargas.excluirCarga('cxs-55040-r0-mrb');
  doPedido.trazerPedidosGerados(banco.gravar());
  assert.deepEqual(cargasDe(55040), []);
  await substituir('55040', caixaria);
  assert.deepEqual(cargasDe(55040), ['cxs-55040-r0-mrb']);
});


test('a correção só diz que o cartão foi atualizado quando há cartão em Cargas', async () => {
  await gerar('77001');
  assert.equal((await gerar('77001', { substituir: true })).correcao.cartao, true);
  // sem unidade não há rota, e o pedido não vira carga
  await gerar('77002', { unidade: '' });
  assert.equal((await gerar('77002', { unidade: '', substituir: true })).correcao.cartao, false);
});

test('gerar de novo um pedido de PÇS traz o cartão que tinha sido excluído em Cargas', async () => {
  await gerar('55050');
  cargas.excluirCarga('pcs-55050-r0-mrb');
  assert.deepEqual(cargasDe(55050), []);
  await gerar('55050', { substituir: true });
  assert.deepEqual(cargasDe(55050), ['pcs-55050-r0-mrb']);
});

test('ao subir o servidor, volta o cartão excluído antes da última geração, e não o excluído depois', async () => {
  await gerar('55051');
  await gerar('55052');
  cargas.excluirCarga('pcs-55051-r0-mrb');
  cargas.excluirCarga('pcs-55052-r0-mrb');
  const db = new DatabaseSync(api.db);
  // 55051 foi gerado de novo depois da exclusão (por um caminho que não recriou o cartão); 55052 não
  db.prepare("UPDATE emissor_pedidos_clonagem SET criado_em = ? WHERE numero = '55051'").run(new Date(Date.now() + 60_000).toISOString());
  db.close();
  doPedido.trazerPedidosGerados(banco.gravar());
  assert.deepEqual(cargasDe(55051), ['pcs-55051-r0-mrb']);
  assert.deepEqual(cargasDe(55052), []);
});

test('mudar o número em Cargas muda também no Histórico e mantém o status', async () => {
  await gerar('55090', { emitirMesmoAssim: true });
  marcarEntregue('pcs-55090-r0-mrb');

  const resposta = await gestao('PATCH', '/cargas/pcs-55090-r0-mrb', { numero: '55091' });

  assert.equal(resposta.status, 200);
  assert.equal(((await resposta.json()) as { id: string }).id, 'pcs-55091-r0-mrb');
  assert.deepEqual(consultar("SELECT DISTINCT numero FROM emissor_pedidos_semana WHERE numero IN ('55090','55091')"), [{ numero: '55091' }]);
  assert.deepEqual(consultar("SELECT numero FROM emissor_pedidos_clonagem WHERE numero IN ('55090','55091')"), [{ numero: '55091' }]);
  assert.deepEqual(cargasDe(55090), []);
  assert.equal(entregas('pcs-55091-r0-mrb')[0].status, 'entregue');
});

test('número já usado em Cargas é recusado sem mexer no Histórico', async () => {
  await gerar('55092', { emitirMesmoAssim: true });
  await gerar('55093', { emitirMesmoAssim: true });

  assert.equal((await gestao('PATCH', '/cargas/pcs-55092-r0-mrb', { numero: '55093' })).status, 409);
  assert.deepEqual(cargasDe(55092), ['pcs-55092-r0-mrb']);
  assert.deepEqual(consultar("SELECT numero FROM emissor_pedidos_clonagem WHERE numero IN ('55092','55093') ORDER BY numero"), [{ numero: '55092' }, { numero: '55093' }]);
});
