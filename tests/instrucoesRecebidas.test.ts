import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { montarApi } from './helpers.ts';
import { montarPdf, paginaPedido, pedidoNosso } from './jbsPdf.ts';

const api = await montarApi();
after(() => api.fechar());

const { prepararTabelasInstrucoes } = await import('../server/email/driveInstrucoes.js' as string);

// PDF fictício com duas instruções e um registro com erro, gravados direto na cópia do banco.
const pdf = montarPdf([
  paginaPedido(pedidoNosso),
  paginaPedido({ ...pedidoNosso, numero: '80000009', instrucao: '90000002', instFilial: '500002' }),
]);
{
  const db = prepararTabelasInstrucoes(new DatabaseSync(api.db));
  const agora = new Date().toISOString();
  const inserir = db.prepare(
    'INSERT INTO emissor_instrucoes_pdf (drive_id, nome, recebido_em, hash, pdf, erro, duplicado, lido_em) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
  );
  inserir.run('TESTE-PDF', 'instrucoes-teste.pdf', agora, 'h1', pdf, null, agora);
  inserir.run('TESTE-ERRO', 'boleto-teste.pdf', agora, 'h2', Buffer.from('%PDF-'), 'não achei instrução JBS neste PDF', agora);
  const instrucao = db.prepare('INSERT INTO emissor_instrucoes_recebidas (drive_id, instrucao, inst_filial) VALUES (?, ?, ?)');
  instrucao.run('TESTE-PDF', '90000001', '500001');
  instrucao.run('TESTE-PDF', '90000002', '500002');
  db.close();
}

test('lista de instruções mostra os PDFs recebidos, os de fora da lista e os com erro', async () => {
  const resposta = await api.get('/api/emissor/jbs/instrucoes');
  assert.equal(resposta.status, 200);
  const corpo = await resposta.json();
  assert.ok(Array.isArray(corpo.instrucoes));
  assert.deepEqual(
    corpo.recebidosForaDaLista.map((r: { instrucao: string; instFilial: string; driveId: string }) => [r.instrucao, r.instFilial, r.driveId]).sort(),
    [
      ['90000001', '500001', 'TESTE-PDF'],
      ['90000002', '500002', 'TESTE-PDF'],
    ],
  );
  assert.deepEqual(
    corpo.recebidosComErro.map((r: { driveId: string; nome: string }) => [r.driveId, r.nome]),
    [['TESTE-ERRO', 'boleto-teste.pdf']],
  );
  assert.equal(corpo.drive.configurado, false);
});

test('carregar PDF recebido monta a instrução escolhida', async () => {
  const certo = await api.get('/api/emissor/jbs/instrucao-recebida/TESTE-PDF?instrucao=90000002&instFilial=500002');
  assert.equal(certo.status, 200);
  const montado = await certo.json();
  assert.equal(montado.encontrado, true);
  assert.equal(montado.instrucao, '90000002');
  assert.equal(montado.instFilial, '500002');
  assert.ok(montado.status);

  const outra = await api.get('/api/emissor/jbs/instrucao-recebida/TESTE-PDF?instrucao=1&instFilial=1');
  assert.equal(outra.status, 404);
  const nada = await api.get('/api/emissor/jbs/instrucao-recebida/NAO-EXISTE?instrucao=90000002&instFilial=500002');
  assert.equal(nada.status, 404);
});

test('procurar agora sem Drive configurado responde 400', async () => {
  const resposta = await api.post('/api/emissor/jbs/sincronizar-instrucoes', {});
  assert.equal(resposta.status, 400);
  assert.match((await resposta.json()).error, /não configurados/);
});
