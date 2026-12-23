import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { PDFParse } from 'pdf-parse';
import { montarApi } from './helpers.ts';
import { extrairPedidos } from '../server/parsers/pedidoJbs.js';
import { analisarRelatorio } from '../server/emissor/emissorJbsMontagem.js';
import { instrucoesAPedir, instrucoesMarcadas, textoDaSolicitacao } from '../src/emissor/solicitacao.ts';
import { cadastro, montarPdf, paginaPedido, pedidoNosso } from './jbsPdf.ts';

const api = await montarApi();
after(() => api.fechar());

const instrucao = (numero: string, unidade = 'ITB', instFilial = '500001') => ({ instrucao: numero, unidade, instFilial });

test('cada instrução do relatório traz as linhas do quadro', () => {
  const pedidos = extrairPedidos(montarPdf([paginaPedido(pedidoNosso)]));
  const [inst] = analisarRelatorio(cadastro, pedidos, []).instrucoes;
  assert.deepEqual(inst.linhas, [
    {
      escala: '1',
      pedidoJbs: '80000001',
      operacao: 3,
      cliente: inst.linhas[0].cliente,
      destino: inst.linhas[0].destino,
      // o 8000 veio em peça: vale o produto em peça do cadastro, com 110 kg cada
      itens: '1.500 kg 372367 - Cupim Congelado, 30 pç 8000 - Traseiro Vaca',
      peso: 1500 + 30 * 110,
      valor: 1500 * 29 + 30 * 110 * 20.5,
      situacao: 'Liberado',
      foraDoCadastro: [],
    },
  ]);
  assert.match(inst.linhas[0].cliente, /CLIENTE TESTE/);
});

test('o texto pede cada instrução uma vez, com a assinatura', () => {
  const texto = textoDaSolicitacao(
    [instrucao('90000001'), instrucao('90000001'), instrucao('90000002', 'DMT', '500003')],
    { hora: 9, assinatura: 'Fulano de Teste\nEmpresa Teste' },
  );
  assert.equal(
    texto,
    'Bom dia,\nPrezado Leandro, por favor encaminhar os arquivos PDF das seguintes instruções:\n\n' +
      'JBS - 90000001 (ITB - 500001)\nJBS - 90000002 (DMT - 500003)\n\n' +
      'Atenciosamente,\nFulano de Teste\nEmpresa Teste',
  );
});

test('uma só instrução vai no singular, com a saudação da hora', () => {
  const texto = textoDaSolicitacao([instrucao('')], { hora: 14, assinatura: '' });
  assert.equal(
    texto,
    'Boa tarde,\nPrezado Leandro, por favor encaminhar o arquivo PDF da seguinte instrução:\n\n' +
      'JBS - sem instrução (ITB - 500001)\n\nAtenciosamente,',
  );
  assert.match(textoDaSolicitacao([instrucao('1')], { hora: 19, assinatura: '' }), /^Boa noite,/);
});

const linha = (n: number) => ({
  escala: String(n), pedidoJbs: `8000000${n}`, operacao: 9, cliente: `CLIENTE TESTE ${n}`, destino: '',
  itens: Array.from({ length: 30 }, (_, i) => `${i + 1} kg 1000${i} - Produto de Teste`).join(', '),
  peso: 6500, valor: 133250, situacao: 'Liberado',
});
const grupo = (n: number) => ({
  instFilial: '500001', instrucao: '90000001', unidade: 'ITB', embarque: '27/11/2026', entrega: '04/12/2026',
  linhas: [linha(n)],
});
const pedirPdf = (corpo: unknown) =>
  fetch(`${api.url}/api/emissor/jbs/solicitacao`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
  });

test('o PDF de controle tem título, quadros e quebra em várias páginas', async () => {
  const resposta = await pedirPdf({ data: '2026-12-10', grupos: Array.from({ length: 8 }, (_, i) => grupo(i + 1)) });
  assert.equal(resposta.status, 200);
  assert.equal(resposta.headers.get('content-type'), 'application/pdf');
  const leitor = new PDFParse({ data: new Uint8Array(await resposta.arrayBuffer()) });
  const { text, total } = await leitor.getText();
  await leitor.destroy();
  assert.ok(total > 1, `páginas: ${total}`);
  for (const esperado of [
    'Solicitação de instruções fechadas - HAJAN (FRIBOI)', '10/12/2026',
    'Inst. Filial 500001 - Instrução 90000001 - ITB - Embarque 27/11/2026 -> Entrega 04/12/2026',
    'CLIENTE TESTE 8', '6.500,00', '133.250,00', 'Liberado',
  ]) assert.ok(text.includes(esperado), `faltou: ${esperado}`);
});

test('sem instrução escolhida não há PDF', async () => {
  assert.equal((await pedirPdf({ data: '2026-12-10', grupos: [] })).status, 400);
  assert.equal((await pedirPdf({ grupos: 'x' })).status, 400);
});

test('produto fora do cadastro continua no quadro, marcado', () => {
  const pedido = { ...pedidoNosso, itens: [...pedidoNosso.itens, ['99999', 'PRODUTO NOVO', '40,00', 'KG', '10,00']] };
  const pedidos = extrairPedidos(montarPdf([paginaPedido(pedido)]));
  const [linhaDoQuadro] = analisarRelatorio(cadastro, pedidos, []).instrucoes[0].linhas;
  assert.ok(linhaDoQuadro.itens.endsWith(', 40 KG 99999 - PRODUTO NOVO (fora do cadastro)'), linhaDoQuadro.itens);
  assert.deepEqual(linhaDoQuadro.foraDoCadastro, ['99999 - PRODUTO NOVO']);
});

test('um dia cheio, com mais de 64 KB de linhas, ainda gera o PDF', async () => {
  const grupos = Array.from({ length: 70 }, (_, i) => grupo(i + 1));
  assert.ok(JSON.stringify(grupos).length > 64 * 1024);
  assert.equal((await pedirPdf({ data: '2026-12-10', grupos })).status, 200);
});

test('vêm marcadas todas as Inst. Filiais sem pedido, com ou sem número de instrução', () => {
  const item = (numero: string, instFilial: string, tipo: string, pdfRecebido = false) => ({
    ...instrucao(numero, 'ITB', instFilial), status: { tipo, numeros: [] }, pdfRecebido,
  });
  const marcadas = instrucoesAPedir([
    item('1', '500001', 'pendente'),
    item('', '500002', 'pendente'),
    item('3', '500003', 'provavel'),
    item('4', '500004', 'gerado'),
    item('5', '500005', 'pendente', true),
  ]);
  assert.deepEqual([...marcadas], [
    'JBS - 1 (ITB - 500001)', 'JBS - sem instrução (ITB - 500002)', 'JBS - 3 (ITB - 500003)',
  ]);
});

test('o que o usuário marcou ou desmarcou sobrevive à releitura do relatório', () => {
  const item = (numero: string, tipo: string) => ({
    ...instrucao(numero, 'ITB', '500001'), status: { tipo, numeros: [] }, pdfRecebido: false,
  });
  const escolhas = { 'JBS - 1 (ITB - 500001)': false, 'JBS - 3 (ITB - 500001)': true };
  // o 2 ganhou pedido entre uma leitura e outra: sai sozinho, porque não foi mexido à mão
  assert.deepEqual(
    [...instrucoesMarcadas([item('1', 'pendente'), item('2', 'gerado'), item('3', 'gerado'), item('4', 'pendente')], escolhas)],
    ['JBS - 3 (ITB - 500001)', 'JBS - 4 (ITB - 500001)'],
  );
});
