import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import XLSX from 'xlsx';
import { after, test } from 'node:test';

const m = await import('../server/faturamento/conferenciaFaturamento.js' as string);
const { criarRouterAbatimentosScript } = await import('../server/abatimentos/abatimentosGmailRoutes.js' as string);
const { criarRouterConferencia } = await import('../server/faturamento/conferenciaFaturamentoRoutes.js' as string);

type Linha = { pedido: string; filial?: string; instrucao?: string; placa?: string; empresa?: string };
const planilha = (linhas: Linha[]) => {
  const cab = ['Empresa de Entrega', 'Código Instrução', 'Pedido', 'Nome do Terceiro', 'Código Instrução Filial', 'Placa do Veículo'];
  const dados = linhas.map((l) => [l.empresa ?? 'RED', l.instrucao ?? '1', l.pedido, 'CLIENTE X', l.filial ?? '100', l.placa ?? '']);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[], cab, ...dados]), 'Plan1');
  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
};

function banco(clones: { numero: string; categoria: string; entregas: Record<string, string>[] }[] = []) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE orders (id INTEGER PRIMARY KEY AUTOINCREMENT, number INTEGER, type TEXT, plates TEXT, branch_instruction TEXT)');
  db.exec('CREATE TABLE emissor_pedidos_clonagem (numero TEXT, categoria TEXT, criado_em TEXT, payload TEXT, PRIMARY KEY (numero, categoria))');
  for (const c of clones) db.prepare('INSERT INTO emissor_pedidos_clonagem VALUES (?, ?, ?, ?)').run(c.numero, c.categoria, 'x', JSON.stringify({ entregas: c.entregas }));
  return m.prepararConferencia(db);
}
const clone = [{ numero: '3878', categoria: 'CXS', entregas: [{ pedido_jbs: '111', inst_filial: '100', placa: 'AAA-1A11' }] }];
const tipos = (db: DatabaseSync) => (db.prepare('SELECT tipo FROM conferencia_faturamento WHERE resolvida_em IS NULL ORDER BY tipo').all() as { tipo: string }[]).map((r) => r.tipo);

test('lê o relatório por pedido, juntando filiais e placas', () => {
  const lidos = m.lerRelatorio(planilha([{ pedido: '111', filial: '100', placa: 'aaa-1a11' }, { pedido: '111', filial: '200', placa: 'BBB2B22' }]));
  assert.equal(lidos.length, 1);
  assert.deepEqual([...lidos[0].filiais], ['100', '200']);
  assert.deepEqual([...lidos[0].placas], ['AAA1A11', 'BBB2B22']);
});

test('planilha que não é o relatório de faturamento é recusada', () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a', 'b'], [1, 2]]), 'x');
  assert.throws(() => m.lerRelatorio(Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }))), /não parece o relatório/);
});

test('planilha com colunas demais é recusada antes de ser lida por inteiro', () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([Array.from({ length: 300 }, (_, i) => `c${i}`)]), 'x');
  assert.throws(() => m.lerRelatorio(Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }))), /colunas demais/);
});

test('acha pedido sem pedido HAJAN, filial e placa diferentes', () => {
  const db = banco(clone);
  const r = m.receberRelatorio(db, planilha([{ pedido: '999' }, { pedido: '111', filial: '777', placa: 'ZZZ9Z99' }]), '2026-12-16T10:00:00Z');
  assert.equal(r.divergencias, 3);
  assert.deepEqual(tipos(db), ['filial_diferente', 'placa_diferente', 'sem_pedido']);
});

test('pedido igual ao do sistema não gera nada, e faturado sem placa não é erro', () => {
  const db = banco(clone);
  assert.equal(m.receberRelatorio(db, planilha([{ pedido: '111', filial: '100', placa: 'AAA1A11' }]), '2026-12-16T10:00:00Z').divergencias, 0);
  assert.equal(m.receberRelatorio(db, planilha([{ pedido: '111', filial: '100', placa: '' }]), '2026-12-16T11:00:00Z').divergencias, 0);
});

test('pedido em 3 filiais e várias instruções é marcado como misturado; em 2 não', () => {
  const db = banco([{ numero: '1', categoria: 'CXS', entregas: [{ pedido_jbs: '5', inst_filial: '1', placa: '' }] }]);
  m.receberRelatorio(db, planilha([{ pedido: '5', filial: '1', instrucao: '11' }, { pedido: '5', filial: '2', instrucao: '22' }, { pedido: '5', filial: '3', instrucao: '33' }]), '2026-12-16T10:00:00Z');
  assert.deepEqual(tipos(db), ['misturada']);
  const db2 = banco([{ numero: '1', categoria: 'CXS', entregas: [{ pedido_jbs: '5', inst_filial: '1', placa: '' }] }]);
  m.receberRelatorio(db2, planilha([{ pedido: '5', filial: '1', instrucao: '11' }, { pedido: '5', filial: '2', instrucao: '22' }]), '2026-12-16T10:00:00Z');
  assert.deepEqual(tipos(db2), []);
});

test('o que some do relatório fecha sozinho; dispensado à mão não volta', () => {
  const db = banco(clone);
  m.receberRelatorio(db, planilha([{ pedido: '999' }, { pedido: '888' }]), '2026-12-16T10:00:00Z');
  const id = (db.prepare("SELECT id FROM conferencia_faturamento WHERE pedido = '888'").get() as { id: number }).id;
  m.dispensar(db, id);
  m.receberRelatorio(db, planilha([{ pedido: '888' }]), '2026-12-17T10:00:00Z');
  assert.deepEqual(tipos(db), []); // 999 fechou sozinho; 888 segue dispensado
  assert.throws(() => m.dispensar(db, id), /não encontrada/);
});

test('e-mail mais antigo ou o mesmo arquivo não refaz a conferência; um aviso por relatório', () => {
  const db = banco(clone);
  const a = planilha([{ pedido: '999' }]);
  assert.equal(m.receberRelatorio(db, a, '2026-12-16T10:00:00Z').novas, 1);
  assert.equal(m.receberRelatorio(db, a, '2026-12-17T10:00:00Z').ignorada, true);
  assert.equal(m.receberRelatorio(db, planilha([{ pedido: '998' }]), '2026-12-15T10:00:00Z').ignorada, true);
  assert.equal((db.prepare('SELECT COUNT(*) c FROM notificacoes').get() as { c: number }).c, 1);
  assert.match((db.prepare('SELECT mensagem FROM notificacoes').get() as { mensagem: string }).mensagem, /1 faturado sem pedido/);
});

test('dispensada à mão volta quando o problema muda; conferir de novo avisa o que é novo', () => {
  const db = banco(clone);
  m.receberRelatorio(db, planilha([{ pedido: '111', filial: '100', placa: 'ZZZ9Z99' }]), '2026-12-16T10:00:00Z');
  m.dispensar(db, (db.prepare('SELECT id FROM conferencia_faturamento').get() as { id: number }).id);
  m.receberRelatorio(db, planilha([{ pedido: '111', filial: '100', placa: 'ZZZ9Z99' }, { pedido: '5' }]), '2026-12-17T10:00:00Z');
  assert.deepEqual(tipos(db), ['sem_pedido']); // mesma placa errada segue dispensada
  m.receberRelatorio(db, planilha([{ pedido: '111', filial: '100', placa: 'YYY8Y88' }]), '2026-12-18T10:00:00Z');
  assert.deepEqual(tipos(db), ['placa_diferente']); // outra placa errada reabre
  assert.equal((db.prepare('SELECT COUNT(*) c FROM notificacoes').get() as { c: number }).c, 3);
});

test('falha na conferência não deixa o relatório guardado como se já tivesse sido conferido', () => {
  const db = banco(clone);
  db.exec('DROP TABLE conferencia_faturamento');
  assert.throws(() => m.receberRelatorio(db, planilha([{ pedido: '999' }]), '2026-12-16T10:00:00Z'));
  assert.equal((db.prepare('SELECT COUNT(*) c FROM conferencia_relatorios').get() as { c: number }).c, 0);
});

test('divergência com pedido HAJAN aparece por número do pedido; sem pedido não', () => {
  const db = banco(clone);
  m.receberRelatorio(db, planilha([{ pedido: '999' }, { pedido: '111', filial: '100', placa: 'ZZZ9Z99' }]), '2026-12-16T10:00:00Z');
  const mapa = m.divergenciasPorPedido(db);
  assert.deepEqual(Object.keys(mapa), ['3878']);
  assert.equal(mapa['3878'][0].tipo, 'placa_diferente');
  assert.deepEqual(mapa['3878'][0].categorias, ['CXS']);
  m.dispensar(db, mapa['3878'][0].id);
  assert.deepEqual(m.divergenciasPorPedido(db), {});
});

test('carga importada em Cargas: não é "sem pedido" e a placa diferente aparece nela', () => {
  const db = banco([]);
  db.prepare('INSERT INTO orders (number, type, plates, branch_instruction) VALUES (?, ?, ?, ?)').run(2651, 'PCS', 'OXW2250', '202.284');
  m.receberRelatorio(db, planilha([{ pedido: '777', filial: '202284', placa: 'OXW2250' }]), '2026-12-16T10:00:00Z');
  assert.deepEqual(tipos(db), []);
  m.receberRelatorio(db, planilha([{ pedido: '777', filial: '202284', placa: 'ZZZ9Z99' }]), '2026-12-17T10:00:00Z');
  assert.deepEqual(tipos(db), ['placa_diferente']);
  const mapa = m.divergenciasPorPedido(db);
  assert.deepEqual(Object.keys(mapa), ['2651']);
  assert.deepEqual(mapa['2651'][0].categorias, ['PCS']);
});

test('Inst. Filial do faturamento já anotada na carga não vira "diferente" do pedido gerado', () => {
  const db = banco(clone);
  db.prepare('INSERT INTO orders (number, type, plates, branch_instruction) VALUES (?, ?, ?, ?)').run(3878, 'CXS', '', '777');
  m.receberRelatorio(db, planilha([{ pedido: '111', filial: '777' }]), '2026-12-16T10:00:00Z');
  assert.deepEqual(tipos(db), []);
});

test('usar a placa do faturamento: atualiza carga e pedido gerado, fecha o aviso e respeita falhas', async () => {
  const db = banco(clone);
  db.prepare('INSERT INTO orders (number, type, plates, branch_instruction) VALUES (?, ?, ?, ?)').run(2651, 'PCS', 'OXW2250', '202.284');
  const ordemId = (db.prepare('SELECT id FROM orders').get() as { id: number }).id;
  m.receberRelatorio(db, planilha([{ pedido: '111', filial: '100', placa: 'ZZZ9Z99' }, { pedido: '777', filial: '202284', placa: 'YYY8Y88' }]), '2026-12-16T10:00:00Z');
  const abertas = db.prepare("SELECT id, pedido FROM conferencia_faturamento WHERE tipo = 'placa_diferente'").all() as { id: number; pedido: string }[];
  assert.equal(abertas.length, 2);
  const chamadas: unknown[] = [];
  const agir = {
    atualizarCarga: (id: number, placas: string) => (chamadas.push(['carga', id, placas]), true),
    atualizarPedido: async (numero: string, montado: unknown) => void chamadas.push(['pedido', numero, montado]),
  };
  assert.ok(m.painelConferencia(db).divergencias.every((d: { usaPlaca: boolean }) => d.usaPlaca));
  for (const d of abertas) await m.usarPlacaDoFaturamento(db, d.id, agir);
  assert.deepEqual(chamadas.find((c) => (c as string[])[0] === 'carga'), ['carga', ordemId, 'YYY-8Y88']);
  assert.deepEqual(chamadas.find((c) => (c as string[])[0] === 'pedido'), ['pedido', '3878', { instFilial: '', entregas: [{ pedido_jbs: '111', placa: 'ZZZ-9Z99' }] }]);
  assert.deepEqual(tipos(db), []);
  await assert.rejects(m.usarPlacaDoFaturamento(db, abertas[0].id, agir), /não encontrada/);
});

test('usar a placa: falha deixa o aviso aberto e muitas placas não oferecem o botão', async () => {
  const db = banco(clone);
  m.receberRelatorio(db, planilha([{ pedido: '111', filial: '100', placa: 'ZZZ9Z99' }]), '2026-12-16T10:00:00Z');
  const id = (db.prepare('SELECT id FROM conferencia_faturamento').get() as { id: number }).id;
  const r = await m.usarPlacaDoFaturamento(db, id, { atualizarCarga: () => true, atualizarPedido: async () => { throw new Error('pedido encerrado'); } });
  assert.match(r.falhas[0], /pedido encerrado/);
  assert.deepEqual(tipos(db), ['placa_diferente']);
  const db2 = banco(clone);
  m.receberRelatorio(db2, planilha([{ pedido: '111', filial: '100', placa: 'AAA1A11' }, { pedido: '111', filial: '100', placa: 'BBB2B22' }, { pedido: '111', filial: '100', placa: 'CCC3C33' }]), '2026-12-16T10:00:00Z');
  assert.ok(m.painelConferencia(db2).divergencias.every((d: { usaPlaca: boolean }) => !d.usaPlaca));
});

test('conferir de novo pega o pedido que o sistema ganhou depois', () => {
  const db = banco([]);
  m.receberRelatorio(db, planilha([{ pedido: '111', filial: '100' }]), '2026-12-16T10:00:00Z');
  assert.deepEqual(tipos(db), ['sem_pedido']);
  db.prepare('INSERT INTO emissor_pedidos_clonagem VALUES (?, ?, ?, ?)').run('3878', 'CXS', 'x', JSON.stringify({ entregas: [{ pedido_jbs: '111', inst_filial: '100' }] }));
  m.conferirDeNovo(db);
  assert.deepEqual(tipos(db), []);
});

const TOKEN = 'y'.repeat(32);
const db = banco(clone);
const app = express();
app.use('/gmail', criarRouterAbatimentosScript({ token: TOKEN, banco: () => db }));
app.use('/painel', criarRouterConferencia({ banco: () => db }));
const servidor = app.listen(0, '127.0.0.1');
await new Promise<void>((resolver) => servidor.once('listening', resolver));
const base = `http://127.0.0.1:${(servidor.address() as { port: number }).port}`;
after(() => {
  servidor.closeAllConnections();
  servidor.close();
});

test('o script do Gmail envia o relatório, e o painel lista, baixa e dispensa', async () => {
  const enviado = await fetch(`${base}/gmail/faturamento`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'x-token-estoque': TOKEN, 'x-email-data': '2026-12-16T10:00:00Z', 'x-nome-arquivo': encodeURIComponent("FATURAMENTO HAJAN DEZ'26.xlsx") },
    body: new Uint8Array(planilha([{ pedido: '999' }])),
  });
  assert.equal(enviado.status, 200);
  const painel = (await (await fetch(`${base}/painel`)).json()) as { relatorio: { nome: string }; divergencias: { id: number; rotulo: string }[] };
  assert.equal(painel.relatorio.nome, "FATURAMENTO HAJAN DEZ'26.xlsx");
  assert.equal(painel.divergencias[0].rotulo, 'faturado sem pedido no sistema');
  const arquivo = await fetch(`${base}/painel/arquivo`);
  assert.equal(arquivo.status, 200);
  assert.ok((await arquivo.arrayBuffer()).byteLength > 100);
  const depois = (await (await fetch(`${base}/painel/${painel.divergencias[0].id}/resolver`, { method: 'POST' })).json()) as { divergencias: unknown[] };
  assert.equal(depois.divergencias.length, 0);
  const manual = await fetch(`${base}/painel/enviar?nome=${encodeURIComponent('relatorio manual.xlsx')}`, { method: 'PUT', body: new Uint8Array(planilha([{ pedido: '888' }])) });
  assert.equal(manual.status, 200);
  const corpo = (await manual.json()) as { divergencias: { pedido: string }[]; relatorio: { nome: string } };
  assert.equal(corpo.relatorio.nome, 'relatorio manual.xlsx');
  assert.deepEqual(corpo.divergencias.map((d) => d.pedido), ['888']);
  assert.equal(((await (await fetch(`${base}/painel/enviar`, { method: 'PUT', body: new Uint8Array(planilha([{ pedido: '888' }])) })).json()) as { ignorada?: boolean }).ignorada, true);
  assert.equal((await fetch(`${base}/painel/enviar`, { method: 'PUT', body: 'lixo' })).status, 400);
  assert.equal((await fetch(`${base}/gmail/faturamento`, { method: 'POST', headers: { 'x-token-estoque': 'errado' }, body: 'x' })).status, 401);
  assert.equal((await fetch(`${base}/gmail/faturamento`, { method: 'POST', headers: { 'x-token-estoque': TOKEN, 'x-email-data': '2026-12-17T10:00:00Z' }, body: 'lixo' })).status, 400);
});
