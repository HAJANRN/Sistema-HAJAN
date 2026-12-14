import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PDFParse } from 'pdf-parse';
import { cargasDoPedido } from '../server/cargaDoPedido.js';
import { gerarPdf } from '../server/emissorPdf.js';
import { linhasHistorico } from '../server/emissorRegras.js';

const ESC = 'ESC Teste - Rep Fulano (0)';
const FINAL = { cliente_jbs: 'LOJA DE FORA (999)', cidade: 'Mossoró', uf: 'RN' };
// o cadastro do ESC só tem o marcador "CIDADE"
const clientes = new Map([[ESC, { cidade: 'CIDADE', uf: 'RN', prazo_padrao: '7' }]]);
const entrega = { cliente: ESC, operacao: 9, destino: '', pesoManual: 500, peso: 500, prazo: '7', produtos: [] };

async function textoDoPdf(entregas: object[]) {
  const buffer = await gerarPdf(
    { numero: '3834', sigla: 'MRB', categorias: 'PÇS', unidade: 'MRB - MATRIZ', dataEmbarque: '2026-12-02', entregas },
    { clientes },
  );
  const leitor = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    return (await leitor.getText()).text;
  } finally {
    await leitor.destroy();
  }
}

test('PDF do pedido mostra o cliente e a cidade do outro representante', async () => {
  const texto = await textoDoPdf([{ ...entrega, jbs: FINAL }]);
  // o mesmo formato do PDF que o Emissor Local já mandava
  assert.match(texto, /Cliente: ESC Teste - Rep Fulano \(0\) \| LOJA DE FORA \(999\)/);
  assert.match(texto, /Cidade: Mossoró - RN/);
  assert.doesNotMatch(texto, /Cidade: CIDADE/);
});

test('PDF de ESC sem os dados da JBS não imprime o marcador de cidade', async () => {
  const texto = await textoDoPdf([entrega]);
  assert.doesNotMatch(texto, /\|[^\n]*LOJA|Rep Fulano \(0\) \|/);
  assert.doesNotMatch(texto, /CIDADE/);
});

test('a carga leva o nome do cliente junto do ESC e a cidade real', () => {
  const [carga] = cargasDoPedido(
    {
      numero: '3834', unidade: 'MRB - MATRIZ', data_embarque: '02/12/2026', data_entrega: '05/12/2026',
      entregas: [{ cliente: ESC, destino: '', operacao: 9, peso_manual: 500, ...FINAL, produtos: [] }],
    },
    { categorias: new Map(), clientes },
  );
  const [parada] = carga.deliveries;
  // começa por ESC: as telas continuam sabendo que a entrega não é nossa
  assert.deepEqual(
    [parada.name, parada.city, parada.uf],
    ['ESC Teste - Rep Fulano - LOJA DE FORA', 'Mossoró', 'RN'],
  );
});

test('o histórico guarda o cliente e a cidade do outro representante', () => {
  const [linha] = linhasHistorico([{ ...entrega, jbs: FINAL }], clientes, 'PÇS');
  assert.deepEqual(
    [linha.cliente, linha.localizacao],
    ['ESC Teste - Rep Fulano - LOJA DE FORA', 'Mossoró-RN'],
  );
});

test('ESC digitado à mão continua com a cidade do cadastro', () => {
  const [carga] = cargasDoPedido(
    {
      numero: '3834', unidade: 'MRB - MATRIZ', data_entrega: '05/12/2026',
      entregas: [{ cliente: ESC, destino: '', operacao: 9, peso_manual: 500, produtos: [] }],
    },
    { categorias: new Map(), clientes },
  );
  // sem cidade a carga inteira perde a previsão de horários
  assert.equal(carga.deliveries[0].city, 'CIDADE');
});
