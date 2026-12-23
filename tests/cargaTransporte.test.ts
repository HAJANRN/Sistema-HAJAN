import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { montarApi } from './helpers.ts';

const api = await montarApi();
after(() => api.fechar());

const { gravar } = await import('../server/emissor/emissorBanco.js' as string);
const { atualizarTransporte } = await import('../server/cargas/transporteInstrucao.js' as string);
const { refreshAutoFields, updateOrderFields } = (await import('../server/base/store.js' as string)) as Record<string, any>;

// o banco de desenvolvimento pode ser antigo: o servidor completa estas colunas ao subir
const { prepararTabelas } = await import('../server/faturamento/driveNotas.js' as string);
prepararTabelas(gravar());

const produto = (categoria: string) => ({
  codigo: `T-${categoria}`, descricao: 'TESTE', qtd: 2, unidade: 'cx', peso: 10, preco: 5, prazo: '7', categoria,
});
const JBS = {
  pedido_jbs: '68999001', inst_filial: '500123', placa: 'aaa-1a11', motorista: 'Fulano de Teste', transportadora: 'Alfa Cargas',
};

async function gerar(numero: string, { jbs = JBS as object | null, unidade = 'MRB - MATRIZ', categorias = ['CXS'] } = {}) {
  const resposta = await api.post('/api/emissor/pedidos', {
    numero, atencao: 'x', local: 'Natal', unidade, substituir: true,
    dataEmissao: '2026-12-01', dataEmbarque: '2026-12-02', dataEntrega: '2026-12-05',
    entregas: [{ cliente: 'Cliente A', operacao: 9, destino: '', produtos: categorias.map(produto), ...(jbs ? { jbs } : {}) }],
  });
  assert.equal(resposta.status, 200);
}

const carga = (numero: string, tipo = 'CXS') =>
  gravar()
    .prepare('SELECT id, plates, plates_auto, branch_instruction, branch_instruction_auto FROM orders WHERE number = ? AND type = ?')
    .get(Number(numero), tipo);
const dados = (numero: string) =>
  gravar().prepare('SELECT sigla, dados FROM transporte_instrucao WHERE numero = ?').all(numero);
const gestao = (metodo: string, rota: string, corpo?: unknown) =>
  fetch(`${api.url}/api/gestao${rota}`, {
    method: metodo, headers: { 'Content-Type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined,
  });

test('a carga do pedido gerado recebe placa e Inst. Filial', async () => {
  await gerar('9910001');
  const c = carga('9910001');
  assert.deepEqual(
    [c.plates, c.plates_auto, c.branch_instruction, c.branch_instruction_auto],
    ['AAA1A11', 1, '500.123', 1],
  );
  const linha = JSON.parse(dados('9910001')[0].dados);
  assert.deepEqual([linha.motoristas, linha.transportadoras], [['FULANO DE TESTE'], ['ALFA CARGAS']]);
});

test('pedido sem dados da JBS não grava nada', async () => {
  await gerar('9910002', { jbs: null });
  assert.equal(dados('9910002').length, 0);
  assert.equal(carga('9910002').plates, null);
});

test('o que foi digitado à mão na carga continua', async () => {
  await gerar('9910003');
  updateOrderFields(carga('9910003').id, { plates: 'BBB2B22' });
  await gerar('9910003');
  assert.equal(carga('9910003').plates, 'BBB2B22');
});

test('número reaproveitado não herda os dados do anterior', async () => {
  await gerar('9910004');
  await gerar('9910004', { jbs: null, unidade: 'ATO - TESTE' });
  refreshAutoFields();
  assert.equal(dados('9910004').length, 0);
  assert.equal(carga('9910004').plates, null);
  assert.equal(carga('9910004').branch_instruction, null);
});

test('no pedido com PÇS e CXS só a caixaria recebe', async () => {
  await gerar('9910005', { categorias: ['CXS', 'PÇS'] });
  assert.equal(carga('9910005').plates, 'AAA1A11');
  assert.equal(carga('9910005', 'PCS').plates, null);
});

test('o PDF de instrução recebido depois substitui o que veio do pedido', async () => {
  await gerar('9910006');
  const db = gravar();
  db.exec(`CREATE TABLE IF NOT EXISTS emissor_instrucoes_pdf (drive_id TEXT PRIMARY KEY, nome TEXT,
    recebido_em TEXT NOT NULL, hash TEXT, pdf BLOB, erro TEXT, duplicado INTEGER NOT NULL DEFAULT 0, lido_em TEXT NOT NULL)`);
  db.prepare("INSERT INTO emissor_instrucoes_pdf (drive_id, recebido_em, pdf, lido_em) VALUES ('t1', 'x', ?, 'x')").run(Buffer.from('x'));
  const ler = () => [{ numero: '68999001', placa: 'CCC3C33', motorista: 'Outro', transportadora: 'Beta', cargas: [{ instrucao: '1', inst_filial: '500123' }] }];
  const emitidos = [{ numero: '9910006', sigla: 'MRB', pedidosJbs: new Set(['68999001']), instFiliais: new Set(['500123']) }];
  atualizarTransporte(db, emitidos, ler);
  refreshAutoFields();
  assert.equal(carga('9910006').plates, 'CCC3C33');
});

test('renumerar leva os dados junto e excluir remove', async () => {
  await gerar('9910007');
  assert.equal((await gestao('PATCH', '/emitidos/9910007', { numero: '9910008' })).status, 200);
  assert.deepEqual([dados('9910007').length, dados('9910008').length], [0, 1]);
  refreshAutoFields();
  assert.equal(carga('9910008').plates, 'AAA1A11');
  assert.equal((await gestao('DELETE', '/emitidos/9910008')).status, 200);
  assert.equal(dados('9910008').length, 0);
});

test('carga de planilha com o mesmo número e outra unidade não recebe os dados', async () => {
  gravar()
    .prepare(`INSERT INTO orders (id, type, number, revision, route, updated_at, source_file)
              VALUES ('cxs-9910009-r0-ato', 'CXS', 9910009, 'R0', 'ATO', 'x', 'planilha.xlsx')`)
    .run();
  await gerar('9910009');
  refreshAutoFields();
  assert.deepEqual([carga('9910009').plates, carga('9910009').branch_instruction], [null, null]);
});

test('gerar de novo não apaga o que veio do PDF de instrução', async () => {
  await gerar('9910010', { jbs: null });
  gravar()
    .prepare('INSERT INTO transporte_instrucao (numero, sigla, dados) VALUES (?, ?, ?)')
    .run('9910010', 'MRB', JSON.stringify({
      numero: '9910010', sigla: 'MRB', instFiliais: ['500999'], placas: ['DDD4D44'], motoristas: [], transportadoras: [],
    }));
  refreshAutoFields();
  await gerar('9910010', { jbs: null });
  assert.equal(carga('9910010').plates, 'DDD4D44');
  await gerar('9910010');
  assert.equal(carga('9910010').plates, 'DDD4D44');
  assert.equal(dados('9910010').length, 1);
});

test('número reaproveitado não herda o que o PDF trouxe para a outra unidade', async () => {
  await gerar('9910011', { jbs: null });
  gravar()
    .prepare('INSERT INTO transporte_instrucao (numero, sigla, dados) VALUES (?, ?, ?)')
    .run('9910011', 'MRB', JSON.stringify({
      numero: '9910011', sigla: 'MRB', instFiliais: ['500999'], placas: ['DDD4D44'], motoristas: [], transportadoras: [],
    }));
  refreshAutoFields();
  await gerar('9910011', { jbs: null, unidade: 'ATO - TESTE' });
  assert.deepEqual([carga('9910011').plates, carga('9910011').branch_instruction], [null, null]);
});

test('unidade escrita sem espaços no traço também recebe', async () => {
  await gerar('9910012', { unidade: 'MRB-MATRIZ' });
  assert.equal(carga('9910012').plates, 'AAA1A11');
});

test('pedido só de PÇS também recebe o transporte da instrução', async () => {
  await gerar('9910020', { categorias: ['PÇS'] });
  assert.equal(carga('9910020', 'PCS').plates, 'AAA1A11');
});
