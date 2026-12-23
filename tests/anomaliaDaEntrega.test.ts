import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const a = await import('../server/anomalias/anomalias.js' as string);
const drive = await import('../server/faturamento/driveNotas.js' as string);
const d = await import('../server/anomalias/anomaliaDaEntrega.js' as string);

function banco() {
  const db = new DatabaseSync(':memory:');
  drive.prepararTabelas(db);
  a.prepararAnomalias(db);
  for (const [numero, cliente] of [['1001', 'CLIENTE UM LTDA'], ['1002', 'CLIENTE UM LTDA'], ['1003', 'CLIENTE UM LTDA']]) {
    db.prepare('INSERT INTO notas_drive (chave, numero, destinatario, atualizado_em) VALUES (?, ?, ?, ?)').run(`CH-${numero}`, numero, cliente, 'x');
  }
  return db;
}

const nota = (number: string, kind?: string) => ({ number, series: '1', date: null, client: null, city: null, kg: 10, value: 10, ...(kind ? { kind } : {}) });

function pedidoCom(notas: unknown[], reason = 'falta_peso', observation: string | null = null) {
  const entrega = { seq: 1, name: 'CLIENTE UM', reason, observation, notasDrive: notas };
  return { id: 'cxs-4000-r0-x', type: 'CXS', number: '4000', deliveries: [entrega] } as never;
}
const entregaDe = (pedido: { deliveries: unknown[] }) => pedido.deliveries[0] as never;

test('motivos de Cargas viram o tipo equivalente e os sem equivalente viram "outro"', () => {
  const esperado: Record<string, string> = {
    falta_peso: 'quebra_peso', falta_pecas: 'troca_falta_peca', falta_peso_peca: 'troca_falta_peca',
    falta_caixa: 'troca_falta_peca', troca_palete: 'troca_falta_peca', sobra_peso: 'sobra_peso',
    qualidade: 'qualidade', sem_vacuo: 'qualidade', produto_invertido: 'qualidade', camera_fria: 'qualidade',
    erro_faturamento: 'outro', desconto_preco: 'outro', erro_digitacao: 'outro', erro_envio_pedido: 'outro',
    divergencia_pedido: 'outro', cadastro: 'outro', atraso_entrega: 'outro', sem_espaco_recebimento: 'outro',
    falha_padrao: 'outro', outro: 'outro',
  };
  for (const [motivo, tipo] of Object.entries(esperado)) assert.equal(d.tipoDoMotivo(motivo), tipo, motivo);
});

test('cria uma anomalia por NF de venda, ligada ao pedido e à entrega', () => {
  const db = banco();
  const pedido = pedidoCom([nota('1001')]);
  const r = d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  assert.equal(r.criadas.length, 1);
  const [x] = r.criadas;
  assert.equal(x.nf, '1001');
  assert.equal(x.tipo, 'quebra_peso');
  assert.equal(x.pedido_id, 'cxs-4000-r0-x');
  assert.equal(x.entrega_seq, 1);
  assert.equal(x.etapa, 'aviso');
  assert.match(x.observacoes, /Criada da entrega do pedido CXS 4000 \(Falta de peso\)/);
});

test('salvar de novo não duplica', () => {
  const db = banco();
  const pedido = pedidoCom([nota('1001')]);
  d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  const segunda = d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  assert.equal(segunda.criadas.length, 0);
  assert.equal(segunda.reaproveitadas.length, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM anomalias').get().n, 1);
});

test('NF fora das notas do Drive, devolução e revenda não criam e dizem por quê', () => {
  const db = banco();
  const pedido = pedidoCom([nota('9999'), nota('1002', 'devolucao'), nota('1003', 'revenda')]);
  const r = d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  assert.equal(r.criadas.length, 0);
  assert.ok(r.motivos.some((m: string) => /9999.*não está nas notas do Drive/.test(m)), r.motivos.join('|'));
  assert.equal(r.motivos.length, 1);
});

test('entrega sem nota de venda diz o motivo', () => {
  const db = banco();
  const pedido = pedidoCom([]);
  const r = d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  assert.equal(r.criadas.length, 0);
  assert.deepEqual(r.motivos, ['entrega sem nota de venda']);
});

test('duas NFs na entrega: uma anomalia para cada, com aviso nas observações', () => {
  const db = banco();
  const pedido = pedidoCom([nota('1001'), nota('1002')], 'erro_faturamento', 'cliente reclamou');
  const r = d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  assert.equal(r.criadas.length, 2);
  for (const x of r.criadas) {
    assert.equal(x.tipo, 'outro');
    assert.match(x.observacoes, /Entrega com 2 notas: cancele a que não se aplica/);
    assert.match(x.observacoes, /cliente reclamou/);
  }
});

test('anomalia da NF já cancelada não é recriada nem mexida', () => {
  const db = banco();
  const pedido = pedidoCom([nota('1001')]);
  const { criadas } = d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  a.cancelarAnomalia(criadas[0].id, 'engano', db);
  const r = d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  assert.equal(r.criadas.length, 0);
  assert.equal(r.reaproveitadas.length, 0);
  assert.ok(r.motivos.some((m: string) => /já cancelada/.test(m)), r.motivos.join('|'));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM anomalias').get().n, 1);
});

test('anomalia de NF criada à mão é reaproveitada e passa a ter a ligação com a entrega', () => {
  const db = banco();
  const feita = a.criarAnomalia({ tipo: 'quebra_peso', chave_nf: 'CH-1001' }, db);
  const pedido = pedidoCom([nota('1001')]);
  const r = d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  assert.equal(r.criadas.length, 0);
  assert.equal(r.reaproveitadas[0].id, feita.id);
  assert.equal(r.reaproveitadas[0].pedido_id, 'cxs-4000-r0-x');
  assert.equal(r.reaproveitadas[0].entrega_seq, 1);
});

test('trocar o motivo e salvar de novo reaproveita a anomalia aberta da entrega, sem criar outra', () => {
  const db = banco();
  const pedido = pedidoCom([nota('1001')], 'falta_peso');
  const { criadas } = d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  const corrigido = pedidoCom([nota('1001')], 'qualidade');
  const r = d.anomaliaDaEntrega(corrigido, entregaDe(corrigido), db);
  assert.equal(r.criadas.length, 0);
  assert.equal(r.reaproveitadas.length, 1);
  assert.equal(r.reaproveitadas[0].id, criadas[0].id);
  assert.equal(r.reaproveitadas[0].tipo, 'qualidade');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM anomalias').get().n, 1);
});

test('trocar o motivo não mexe no tipo de anomalia que já andou de etapa', () => {
  const db = banco();
  const pedido = pedidoCom([nota('1001')], 'falta_peso');
  const { criadas } = d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  a.avancarEtapa(criadas[0].id, db);
  const corrigido = pedidoCom([nota('1001')], 'qualidade');
  const r = d.anomaliaDaEntrega(corrigido, entregaDe(corrigido), db);
  assert.equal(r.reaproveitadas[0].tipo, 'quebra_peso');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM anomalias').get().n, 1);
});

test('e-mail com tipo só suposto não cai na anomalia "outro" criada por Cargas', () => {
  const db = banco();
  const pedido = pedidoCom([nota('1001')], 'erro_faturamento');
  d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  const r = a.registrarAnomaliaDeEmail({ nfs: ['1001'], tipo: 'quebra_peso', assumido: true, ce: '10/26', assunto: 'CE 10/26 NF 1001' }, db);
  assert.equal(r[0].anomalia.tipo, 'quebra_peso');
  assert.equal(r[0].criada, true);
  assert.equal(db.prepare("SELECT etapa FROM anomalias WHERE tipo = 'outro'").get().etapa, 'aviso');
});

function pedidoCompleto(notas: unknown[]) {
  const entrega = {
    seq: 1, name: 'CLIENTE UM', city: 'NATAL', uf: 'RN', reason: 'falta_peso', observation: 'faltou 2 caixas', note: null,
    products: [
      { code: '100', name: 'ACEM', kg: 50, boxes: 5 },
      { code: '200', name: 'PALETA', kg: 30, boxes: 3 },
    ],
    notasDrive: notas,
  };
  return {
    id: 'cxs-4000-r0-x', type: 'CXS', number: '4000', route: 'ROTA NATAL', plates: 'ABC1D23',
    instrucaoTransporte: { transportadora: 'TRANSP SOL', motorista: 'JOAO' },
    deliveries: [entrega],
  } as never;
}

test('a anomalia nasce com o máximo de dados do pedido, da entrega e da nota', () => {
  const db = banco();
  const pedido = pedidoCompleto([{ ...nota('1001'), items: [{ code: '100', kg: 48 }] }]);
  const { criadas } = d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  const x = criadas[0];
  assert.equal(x.rota, 'ROTA NATAL');
  assert.equal(x.pedido, 'CXS 4000');
  assert.equal(x.placa, 'ABC1D23');
  assert.equal(x.transportadora, 'TRANSP SOL');
  assert.equal(x.motorista, 'JOAO');
  assert.deepEqual(x.itens_ce, [{ produto: '100 ACEM', faturado_kg: 48, quebra_kg: null, preco: null }]);
  assert.match(x.observacoes, /Cliente: CLIENTE UM · NATAL\/RN/);
  assert.match(x.observacoes, /faltou 2 caixas/);
});

test('sem itens na nota, a anomalia leva todos os produtos da entrega', () => {
  const db = banco();
  const pedido = pedidoCompleto([nota('1001')]);
  const { criadas } = d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  assert.deepEqual(criadas[0].itens_ce.map((i: { produto: string; faturado_kg: number }) => [i.produto, i.faturado_kg]), [['100 ACEM', 50], ['200 PALETA', 30]]);
});

test('ao reaproveitar, completa só o que está vazio e nunca sobrescreve o que a equipe digitou', () => {
  const db = banco();
  const feita = a.criarAnomalia({ tipo: 'quebra_peso', chave_nf: 'CH-1001', motorista: 'DIGITADO', observacoes: 'minha obs' }, db);
  const pedido = pedidoCompleto([nota('1001')]);
  const r = d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  const x = r.reaproveitadas[0];
  assert.equal(x.id, feita.id);
  assert.equal(x.motorista, 'DIGITADO');
  assert.equal(x.transportadora, 'TRANSP SOL');
  assert.equal(x.rota, 'ROTA NATAL');
  assert.equal(x.observacoes, 'minha obs');
});

test('salvar a entrega já preenche os campos do texto da CE, sem apagar o digitado', () => {
  const db = banco();
  db.prepare("UPDATE notas_drive SET emissao = '2026-08-28T10:00:00-03:00' WHERE numero = '1001'").run();
  const pedido = pedidoCom([nota('1001')], 'divergencia_pedido', 'Cliente sem espaço.') as any;
  Object.assign(pedido.deliveries[0], { seq: 4, city: 'RUSSAS', uf: 'CE' });
  const [x] = d.anomaliaDaEntrega(pedido, entregaDe(pedido), db).criadas;
  assert.equal(x.data_embarque, '2026-08-28');
  assert.equal(x.entrega_desc, '4ª entrega: NF 1001 (CLIENTE UM, RUSSAS/CE)');
  assert.equal(x.ocorrido, 'Cliente sem espaço.');
  assert.equal(x.motivo_devolucao, 'Divergência de pedido');
  assert.equal(x.carga, '1 entrega');
  a.atualizarAnomalia(x.id, { ocorrido: 'Texto da equipe' }, db);
  d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  assert.equal(a.obterAnomalia(x.id, db).ocorrido, 'Texto da equipe');
});

test('número da CE: avisa as outras NFs que já o usam, lembra o último At. Sr. e acha as anomalias da entrega', () => {
  const db = banco();
  const pedido = pedidoCom([nota('1001'), nota('1002')]);
  d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  const [um, dois] = a.daEntrega('cxs-4000-r0-x', 1, db);
  assert.deepEqual([um.nf, dois.nf], ['1001', '1002']);
  a.atualizarAnomalia(um.id, { ce: '10/26', ce_destinatario: 'Sr. Fulano' }, db);
  assert.deepEqual(a.outrasNfsComACe('10/26', dois.id, db), ['1001']);
  assert.deepEqual(a.outrasNfsComACe('10/26', um.id, db), []);
  assert.deepEqual(a.outrasNfsComACe('', dois.id, db), []);
  assert.equal(a.ultimoDestinatario(db), 'Sr. Fulano');
});

test('pedido com praça sai como a equipe escreve ("2577 TCM")', () => {
  const db = banco();
  const pedido = Object.assign(pedidoCom([nota('1001')]) as any, { route: 'TCM' });
  assert.equal(d.anomaliaDaEntrega(pedido, entregaDe(pedido), db).criadas[0].pedido, '4000 TCM');
});

test('motivo corrigido troca o texto automático e preserva o digitado; cancelada some do card', () => {
  const db = banco();
  const pedido = pedidoCom([nota('1001')], 'falta_peso') as any;
  const [x] = d.anomaliaDaEntrega(pedido, entregaDe(pedido), db).criadas;
  pedido.deliveries[0].reason = 'qualidade';
  d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  assert.notEqual(a.obterAnomalia(x.id, db).motivo_devolucao, x.motivo_devolucao);
  a.atualizarAnomalia(x.id, { motivo_devolucao: 'Texto da equipe' }, db);
  pedido.deliveries[0].reason = 'falta_peso';
  d.anomaliaDaEntrega(pedido, entregaDe(pedido), db);
  assert.equal(a.obterAnomalia(x.id, db).motivo_devolucao, 'Texto da equipe');
  a.cancelarAnomalia(x.id, 'engano', db);
  assert.deepEqual(a.daEntrega('cxs-4000-r0-x', 1, db), []);
});
