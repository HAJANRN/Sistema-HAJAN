import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { PDFParse } from 'pdf-parse';
import { invoicesForDelivery, type Delivery, type Order } from '../src/types.ts';

// o banco é escolhido quando o servidor é carregado: por isso as importações vêm depois
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-teste-esc-'));
process.env.FRIBOI_DB = path.join(dir, 'hajan.db');
const store = await import('../server/base/store.js' as string);
const { cargasDoPedido } = await import('../server/cargas/cargaDoPedido.js' as string);
const { gerarPdf } = await import('../server/emissor/emissorPdf.js' as string);
const { linhasHistorico } = await import('../server/emissor/emissorRegras.js' as string);
store.initStore();
after(() => {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // no Windows o banco aberto segura o arquivo
  }
});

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

test('destino próprio não ganha o cliente do outro representante no nome', () => {
  const [carga] = cargasDoPedido(
    {
      numero: '3834', unidade: 'MRB - MATRIZ', data_entrega: '05/12/2026',
      entregas: [{ cliente: ESC, destino: 'MERCADO DESTINO (12)', operacao: 9, peso_manual: 500, ...FINAL, produtos: [] }],
    },
    { categorias: new Map(), clientes },
  );
  assert.equal(carga.deliveries[0].name, 'MERCADO DESTINO');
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

// --- o nome do cliente na entrega ESC não pode puxar nota nem faturamento nossos
const deles = 'ESC Teste - Rep Fulano - SUPERMERCADO ESTRELA';
const entregaDe = (seq: number, name: string, city = '') =>
  ({ seq, name, city, weightKg: 500, products: [] }) as unknown as Delivery;

test('nota do cliente fica na nossa entrega, não na do outro representante', () => {
  const order = {
    type: 'CXS',
    deliveries: [entregaDe(1, 'SUPERMERCADO ESTRELA', 'Natal'), entregaDe(2, deles, 'Mossoró'), entregaDe(3, 'PADARIA LUA', 'Natal')],
    billing: {
      invoices: [
        { number: '1', client: 'SUPERMERCADO ESTRELA', city: 'Natal', kg: 480 },
        // praça onde só há a entrega deles: a nota nossa não vai para lá
        { number: '2', client: 'SUPERMERCADO AURORA', city: 'Mossoró', kg: 120 },
      ],
    },
  } as unknown as Order;

  assert.deepEqual(invoicesForDelivery(order, order.deliveries[0]).map((n) => n.number), ['1']);
  assert.deepEqual(invoicesForDelivery(order, order.deliveries[1]), []);
});

test('faturamento não vai para a carga que só tem o cliente como entrega de outro representante', () => {
  const db = new DatabaseSync(process.env.FRIBOI_DB!);
  const inserir = (id: string, numero: number, nomes: string[]) => {
    db.prepare(`INSERT INTO orders (id, type, number, revision, route, total_kg, ship_date, delivery_date, updated_at)
      VALUES (?, 'CXS', ?, 'R0', 'ZZA', 100, '2026-11-24', '2026-11-29', 'x')`).run(id, numero);
    nomes.forEach((nome, seq) => db.prepare('INSERT INTO deliveries (order_id, seq, name) VALUES (?, ?, ?)').run(id, seq, nome));
  };
  // duas entregas nossas e uma nota só: a carga só casaria pelo nome do cliente
  inserir('deles', 9002, ['SEM NOTA', 'OUTRA SEM NOTA', deles]);
  store.applyBilling('FATURAMENTO (1).xlsx', {
    rows: 1,
    dataDate: '2026-11-25',
    groups: [{
      planNumber: null, company: 'ZZA', rows: 1,
      billing: {
        kg: 100, value: 1000, rows: 1, hasSales: true, hasReturns: false, instruction: 'INSTRUCAO TESTE',
        instructionCode: '999999', invoices: [{ number: '1', kind: 'venda', kg: 100 }], clients: ['SUPERMERCADO ESTRELA'],
        cities: [], erpOrders: [], plates: [], deliveryDates: ['2026-11-29'], shipDates: ['2026-11-24'],
      },
    }],
  });
  const vinculos = db.prepare('SELECT order_id FROM billing').all().map((l) => l.order_id);
  db.close();
  assert.deepEqual(vinculos, []);
});
