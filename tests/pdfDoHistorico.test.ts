import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { PDFParse } from 'pdf-parse';
import { montarApi } from './helpers.ts';

const api = await montarApi();
after(() => api.fechar());

const gerar = async (numero: string) => {
  const resposta = await api.post('/api/emissor/pedidos', {
    numero,
    atencao: 'Helcio Venancio',
    local: 'Natal',
    unidade: 'MRB - MATRIZ',
    observacao: '',
    dataEmissao: '2026-11-27',
    dataEmbarque: '2026-11-27',
    dataEntrega: '2026-12-01',
    entregas: [
      {
        cliente: 'Cliente A',
        operacao: 3,
        destino: 'SEM DESTINO',
        pesoManual: null,
        produtos: [{ codigo: 'TST1', descricao: 'PATINHO', qtd: 10, unidade: 'CX', peso: 15.5, preco: 19.5, prazo: '30' }],
      },
    ],
  });
  return ((await resposta.json()) as { arquivo: string }).arquivo;
};

const comecaComPdf = async (resposta: Response) =>
  Buffer.from(await resposta.arrayBuffer()).subarray(0, 4).toString() === '%PDF';

test('o histórico baixa o PDF que foi emitido', async () => {
  const arquivo = await gerar('7101');

  const resposta = await api.get('/api/emissor/pedidos/7101/pdf');

  assert.equal(resposta.status, 200);
  assert.ok(decodeURIComponent(resposta.headers.get('content-disposition') ?? '').includes(arquivo));
  assert.ok(await comecaComPdf(resposta));
});

test('sem o arquivo em disco, refaz pelo clone e diz que foi refeito', async () => {
  const arquivo = await gerar('7102');
  for (const pasta of [api.pdfs, api.pdfsLocal]) fs.rmSync(path.join(pasta, arquivo), { force: true });

  const resposta = await api.get('/api/emissor/pedidos/7102/pdf');

  assert.equal(resposta.status, 200);
  assert.match(decodeURIComponent(resposta.headers.get('content-disposition') ?? ''), /refeito/);
  assert.ok(await comecaComPdf(resposta));
  assert.ok(!fs.existsSync(path.join(api.pdfsLocal, arquivo)), 'baixar não pode gravar arquivo novo');
});

test('número que não existe ou inválido não vira download', async () => {
  assert.equal((await api.get('/api/emissor/pedidos/999999/pdf')).status, 404);
  assert.equal((await api.get('/api/emissor/pedidos/..%2Fx/pdf')).status, 400);
});

/** Formato do Emissor antigo (33 dos 42 clones do banco): `produto` junto e operação por extenso. */
const ANTIGO = {
  numero: '7200',
  atencao: 'Atendente',
  local: 'Natal',
  unidade: 'PIB - PIMENTA BUENO',
  observacao: '',
  data_pedido: '01/11/2026',
  data_embarque: '02/11/2026',
  data_entrega: '09/11/2026',
  entregas: [
    {
      cliente: 'Cliente A',
      operacao: 'Operação 9',
      destino: '',
      produtos: [{ produto: '40 - C. Mole Resfriado', qtd: 1000, unidade: 'kg', peso: 1, preco: 10, prazo: '' }],
    },
  ],
};

const gravarAntigo = () => {
  const db = new DatabaseSync(api.db);
  db.prepare('INSERT OR REPLACE INTO emissor_pedidos_clonagem (numero, categoria, payload, criado_em) VALUES (?, ?, ?, ?)').run(
    '7200', 'CXS', JSON.stringify(ANTIGO), '2026-11-01',
  );
  db.prepare(
    `INSERT OR REPLACE INTO emissor_pedidos_semana (numero, categoria, sigla, data_embarque, data_entrega, criado_em, linhas)
     VALUES ('7200', 'CXS', 'PIB', '2026-11-02', '2026-11-09', '2026-11-01', '[]')`,
  ).run();
  db.close();
};

const textoDoPdf = async (resposta: Response) => {
  const leitor = new PDFParse({ data: new Uint8Array(await resposta.arrayBuffer()) });
  try {
    return (await leitor.getText()).text;
  } finally {
    await leitor.destroy();
  }
};

test('pedido no formato antigo é refeito com código, produto, operação e categoria', async () => {
  gravarAntigo();

  const resposta = await api.get('/api/emissor/pedidos/7200/pdf?sigla=PIB&embarque=2026-11-02');

  assert.match(decodeURIComponent(resposta.headers.get('content-disposition') ?? ''), /Pedido Hajan CXS/);
  const texto = await textoDoPdf(resposta);
  assert.match(texto, /C\. Mole Resfriado/);
  assert.match(texto, /Opera..o 9/);
  assert.doesNotMatch(texto, /Opera..o 3/);
});

test('clonar no Revisor um pedido antigo traz código, descrição e operação', async () => {
  gravarAntigo();

  const { payload } = (await (await api.get('/api/emissor/clones/7200')).json()) as {
    payload: { entregas: { operacao: number; produtos: { codigo: string; descricao: string }[] }[] };
  };

  assert.equal(payload.entregas[0].operacao, 9);
  assert.equal(payload.entregas[0].produtos[0].codigo, '40');
  assert.equal(payload.entregas[0].produtos[0].descricao, 'C. Mole Resfriado');
});

test('número repetido baixa o PDF da linha escolhida, nunca o de outro pedido', async () => {
  const arquivo = await gerar('7300');
  const db = new DatabaseSync(api.db);
  // o mesmo número usado antes por outra unidade, cujo PDF não está nesta máquina
  db.prepare(
    `INSERT INTO emissor_pedidos_semana (numero, categoria, sigla, data_embarque, data_entrega, criado_em, linhas)
     VALUES ('7300', 'CXS', 'ARA', '2026-11-19', '2026-11-25', '2026-11-18', '[]')`,
  ).run();
  db.close();

  const certo = await api.get('/api/emissor/pedidos/7300/pdf?sigla=MRB&embarque=2026-11-27');
  assert.ok(decodeURIComponent(certo.headers.get('content-disposition') ?? '').includes(arquivo));

  const outro = await api.get('/api/emissor/pedidos/7300/pdf?sigla=ARA&embarque=2026-11-19');
  assert.equal(outro.status, 404);
});

test('sigla ou embarque fora do formato são recusados', async () => {
  const caminho = '/api/emissor/pedidos/7001/pdf';
  assert.equal((await api.get(`${caminho}?sigla=${encodeURIComponent('../x')}`)).status, 400);
  assert.equal((await api.get(`${caminho}?sigla=MRB&embarque=27-11-2026`)).status, 400);
});
