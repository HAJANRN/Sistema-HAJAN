import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { montarApi } from './helpers.ts';

const api = await montarApi();
after(() => api.fechar());
const { podeAcessarApi } = await import('../server/usuarios/equipes.js' as string);

const ROTA = '/api/emissor/importar/historico';
/** Envia como a tela: o banco e, se houver, os arquivos de pedido da pasta da rede. */
const enviar = (consulta: string, banco: Buffer | string | null, pasta: Record<string, string> = {}) => {
  const form = new FormData();
  if (banco !== null) form.append('arquivos', new File([banco], 'hajan_pedidos.db'));
  for (const [nome, texto] of Object.entries(pasta)) form.append('arquivos', new File([texto], nome));
  return fetch(`${api.url}${ROTA}${consulta}`, { method: 'POST', body: form });
};

const temporarios = () => fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('hist-emissor-')).sort();

function bancoLocal() {
  const arquivo = path.join(api.dir, 'local.db');
  fs.rmSync(arquivo, { force: true });
  const db = new DatabaseSync(arquivo);
  db.exec(`
    CREATE TABLE pedidos_semana (numero TEXT, categoria TEXT, sigla TEXT, data_embarque TEXT, data_entrega TEXT,
      criado_em TEXT, linhas TEXT);
    CREATE TABLE pedidos_clonagem (numero TEXT PRIMARY KEY, criado_em TEXT, payload TEXT);
    CREATE TABLE instrucoes_jbs (instrucao TEXT, inst_filial TEXT, unidade TEXT, dt_instrucao TEXT, embarque TEXT,
      entrega TEXT, pedidos_jbs TEXT, pedidos_texto TEXT, criado_em TEXT, atualizado_em TEXT);
    INSERT INTO pedidos_semana VALUES ('9900001','CXS','AAA','2026-11-03','2026-11-06','2026-11-01T10:00:00','[]');
    INSERT INTO pedidos_clonagem VALUES ('9900001','2026-11-01T10:00:00','{"numero":"9900001","entregas":[]}');`);
  db.close();
  return fs.readFileSync(arquivo);
}

const noSite = () => {
  const db = new DatabaseSync(api.db, { readOnly: true });
  try {
    return db.prepare("SELECT COUNT(*) AS n FROM emissor_pedidos_clonagem WHERE numero = '9900001'").get()?.n;
  } finally {
    db.close();
  }
};

test('só Administração e TI importam o histórico', () => {
  for (const papel of ['logistica', 'vendas']) {
    assert.equal(podeAcessarApi(papel, 'POST', '/emissor/importar/historico'), false);
  }
  assert.equal(podeAcessarApi('administracao', 'POST', '/emissor/importar/historico'), true);
});

test('mostra o resumo sem gravar e só grava quando confirmado', async () => {
  const banco = bancoLocal();
  const antes = temporarios();

  const previa = await (await enviar('', banco)).json();
  assert.deepEqual([previa.novos, previa.importado], [['9900001'], false]);
  assert.equal(noSite(), 0);

  const feito = await (await enviar('?confirmar=1', banco)).json();
  assert.deepEqual([feito.novos, feito.importado], [['9900001'], true]);
  assert.equal(noSite(), 1);

  const ruim = await enviar('?confirmar=1', 'abc');
  assert.equal(ruim.status, 400);
  assert.match((await ruim.json()).error, /hajan_pedidos\.db/);
  assert.deepEqual(temporarios(), antes);
});

test('pedido importado não cria carga quando o servidor sobe', async () => {
  const arquivo = path.join(api.dir, 'antigo.db');
  fs.writeFileSync(arquivo, bancoLocal());
  const db = new DatabaseSync(arquivo);
  // formato do Emissor Local: produto junto, operação por extenso e sem categoria
  const payload = {
    numero: '9900002', unidade: 'AAA - TESTE', data_embarque: '01/12/2098', data_entrega: '05/12/2098',
    entregas: [{ cliente: 'Cliente A', operacao: 'Operação 9', produtos: [{ produto: '40 - PRODUTO', qtd: 10, unidade: 'kg', peso: 1 }] }],
  };
  db.prepare('INSERT INTO pedidos_clonagem VALUES (?, ?, ?)').run('9900002', '2026-12-01T10:00:00', JSON.stringify(payload));
  db.close();
  await enviar('?confirmar=1', fs.readFileSync(arquivo));

  const { gravar } = await import('../server/emissor/emissorBanco.js' as string);
  const { trazerPedidosGerados } = await import('../server/cargas/cargaDoPedido.js' as string);
  const site = gravar();
  trazerPedidosGerados(site);
  assert.equal(site.prepare('SELECT COUNT(*) AS n FROM orders WHERE number = 9900002').get()?.n, 0);
  // o mesmo pedido gerado no site continua entrando em Cargas
  site.prepare('UPDATE emissor_pedidos_clonagem SET payload = ? WHERE numero = ?').run(JSON.stringify(payload), '9900002');
  trazerPedidosGerados(site);
  assert.equal(site.prepare('SELECT COUNT(*) AS n FROM orders WHERE number = 9900002').get()?.n, 1);
});

const daPasta = (numero: string, unidade: string, dataPedido = '27/11/2026') =>
  JSON.stringify({
    numero, unidade: `${unidade} - TESTE`, data_pedido: dataPedido, data_embarque: '26/11/2026',
    data_entrega: '04/12/2026', entregas: [{ cliente: 'Cliente A', operacao: 'Operação 9', produtos: [] }],
  });

const clone = (numero: string) => {
  const db = new DatabaseSync(api.db, { readOnly: true });
  try {
    return db.prepare('SELECT criado_em, payload FROM emissor_pedidos_clonagem WHERE numero = ?').get(numero);
  } finally {
    db.close();
  }
};

test('arquivos da pasta completam o que falta no banco, sem repetir', async () => {
  const pasta = {
    '9900003.json': daPasta('9900003', 'AAA'),
    '9900001.json': daPasta('9900001', 'BBB'), // o banco também tem este: vale o do banco
    '9900004.json': '{',
    'leia-me.txt': 'ignorado',
  };
  const feito = await (await enviar('?confirmar=1', bancoLocal(), pasta)).json();
  assert.ok(feito.novos.includes('9900003'));
  assert.equal(feito.novos.filter((n: string) => n === '9900001').length, 0); // já importado antes
  assert.deepEqual(feito.invalidos, ['9900004']);
  assert.equal(clone('9900003')?.criado_em, '2026-11-27T00:00:00');
  assert.equal(JSON.parse(String(clone('9900003')?.payload)).importado, 'emissor-local');
});

test('só os arquivos da pasta também valem, e outro pedido com o mesmo nº é conflito', async () => {
  const feito = await (await enviar('?confirmar=1', null, { '9900005.json': daPasta('9900005', 'AAA') })).json();
  assert.deepEqual(feito.novos, ['9900005']);

  const depois = await (await enviar('', null, { '9900005.json': daPasta('9900005', 'CCC') })).json();
  assert.deepEqual([depois.conflitos, depois.jaExistem], [['9900005'], []]);

  const nada = await enviar('', null, { 'foto.png': 'x' });
  assert.equal(nada.status, 400);
});
