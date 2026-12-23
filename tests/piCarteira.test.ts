import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lerPaginasPi } from '../server/parsers/pedidosPi.js';
import { gerarPisDaCarteira, marcarRepetidos, resumoDaCarteira } from '../server/vendas/piCarteira.js';

/* Dados inventados, no mesmo desenho do texto que sai do PDF. */
type Opcoes = {
  numero?: string;
  operacao?: string;
  situacao?: string;
  rua?: string;
  embarque?: string;
  itens?: string[];
  total?: string;
  liquido?: string;
  vencimento?: boolean;
};

const ITEM_KG =
  '01 100001 COSTELA DE TESTE CONGELADA\t6.500,000 KG \t20,50000 \t3 \t1558 \t100001\tS-CARNES-TERCEIRO-VENDA MI-C/MOV \tCOSTELA DE TESTE\t133.250,000 \t0,00 \t1 15\t1558';
const ITEM_PC =
  '02 100002 DIANTEIRO DE TESTE RESFRIADO \t40,000 PC \t26,50000 \t3 \t1550 \t100002\tS-CARNES-TERCEIRO-VENDA MI-C/MOV \tDIANTEIRO DE TESTE\t58.300,000 \t0,00 \t0 \t1\t1550';

function pagina({
  numero = '11111111',
  operacao = '9 - S-Carnes-Terceiro-Venda-C/Mov',
  situacao = 'Liberado',
  rua = 'RUA DAS FLORES 10',
  embarque = '07/12/2026',
  itens = [ITEM_KG],
  total = '133.250,000',
  liquido = '6.500,000',
  vencimento = true,
}: Opcoes = {}) {
  return [
    `Pedido Comercial - Nº ${numero} - MTZ`,
    `Operação Comercial: ${operacao}`,
    'Empresa: 28 - MATRIZ Data Lançamento: 04/12/2026',
    '900001 MERCADO EXEMPLO LTDA\tTerceiro Logística',
    'Distância (Km):\t11.222.333/0001-44 20.000.000-0 CEP: 59.000-000\tI.E.:\tCNPJ/CPF:',
    `Situação: ${situacao} \tPed.Representante: \tPed.Terceiro:`,
    'Complemento:\t' + rua,
    'NATAL \tRN',
    '900001-MERCADO EXEMPLO LTDA',
    'Cliente (Razão Social): MERCADO EXEMPLO DE ALIMENTOS LTDA',
    `01 11/12/2026 ${embarque} Não 26000000 \t4`,
    'Item \tProduto \tQtde Un. \tPreço',
    ...itens,
    `PESOS ESTIMADOS - Líquido: ${liquido}`,
    `${total} \t0,00`,
    ...(vencimento
      ? [
          'Vencimento',
          '025 \t33,33 % COB-BOLETO BANCÁRIO\t10/01/2027\t3-Faturamento',
          '030 \t33,33 % COB-BOLETO BANCÁRIO\t15/01/2027\t3-Faturamento',
          '035 \t33,34 % COB-BOLETO BANCÁRIO\t20/01/2027\t3-Faturamento',
        ]
      : []),
  ].join('\n');
}

const MAE = '1857 - S-Carnes-Terceiro-Venda-Pedido Mãe-Negociação Preço';

test('lê cliente, endereço, itens, valor e vencimento do pedido', () => {
  const [p] = lerPaginasPi([pagina({ itens: [ITEM_KG, ITEM_PC], total: '191.550,000', liquido: '8.700,000' })]);
  assert.equal(p.numero, '11111111');
  assert.equal(p.operacao, 'Venda-C/Mov');
  assert.equal(p.mae, false);
  assert.equal(p.codigo, '900001');
  assert.equal(p.cliente, 'MERCADO EXEMPLO DE ALIMENTOS LTDA');
  assert.equal(p.cnpj, '11.222.333/0001-44');
  assert.equal(p.endereco, 'RUA DAS FLORES 10, NATAL, RN');
  assert.equal(p.embarque, '07/12/2026');
  assert.equal(p.entrega, '11/12/2026');
  assert.deepEqual(p.itens, [
    { codigo: '100001', produto: 'COSTELA DE TESTE CONGELADA', quantidade: 6500, unidade: 'KG', preco: 20.5, total: 133250 },
    { codigo: '100002', produto: 'DIANTEIRO DE TESTE RESFRIADO', quantidade: 40, unidade: 'PC', preco: 26.5, total: 58300 },
  ]);
  assert.equal(p.totalValor, 191550);
  assert.equal(p.totalKg, 8700);
  assert.equal(p.prazo, '25/30/35 dias (10/01/2027, 15/01/2027, 20/01/2027)');
  assert.deepEqual(p.avisos, []);
});

test('avisa quando o pedido está bloqueado ou os itens não fecham com o total', () => {
  const [p] = lerPaginasPi([pagina({ situacao: 'Bloqueado (LIMITE)', total: '999.000,000' })]);
  assert.deepEqual(p.avisos, ['Bloqueado (LIMITE)', 'a soma dos itens não bate com o total do pedido']);
});

test('pedido mãe que aparece de novo como venda sai como repetido e fica a venda', () => {
  const lidos = lerPaginasPi([
    pagina({ numero: '11111111', operacao: MAE, embarque: '31/12/2026', vencimento: false }),
    pagina({ numero: '22222222' }),
  ]);
  const [mae, venda] = marcarRepetidos(lidos);
  assert.equal(mae.repetidoDe, '22222222');
  assert.equal(mae.operacao, 'Pedido mãe');
  assert.equal(venda.repetidoDe, null);
});

test('itens iguais para outro endereço ou em outra data não são repetidos', () => {
  const lidos = lerPaginasPi([
    pagina({ numero: '11111111' }),
    pagina({ numero: '22222222', rua: 'AVENIDA BRASIL 200' }),
    pagina({ numero: '33333333', embarque: '18/12/2026' }),
  ]);
  assert.deepEqual(marcarRepetidos(lidos).map((p) => p.repetidoDe), [null, null, null]);
});

test('o mesmo pedido duas vezes, com as mesmas datas, sai uma vez só', () => {
  const lidos = lerPaginasPi([pagina({ numero: '11111111' }), pagina({ numero: '22222222' })]);
  assert.deepEqual(marcarRepetidos(lidos).map((p) => p.repetidoDe), [null, '11111111']);
});

test('cada venda só cobre um pedido mãe', () => {
  const lidos = lerPaginasPi([
    pagina({ numero: '11111111', operacao: MAE, vencimento: false }),
    pagina({ numero: '22222222', operacao: MAE, vencimento: false }),
    pagina({ numero: '33333333' }),
  ]);
  assert.deepEqual(marcarRepetidos(lidos).map((p) => p.repetidoDe), ['33333333', null, null]);
});

test('o resumo conta as PIs sem os repetidos e gera uma página por pedido', async () => {
  const pedidos = marcarRepetidos(
    lerPaginasPi([
      pagina({ numero: '11111111', operacao: MAE, vencimento: false }),
      pagina({ numero: '22222222' }),
      pagina({ numero: '33333333', rua: 'AVENIDA BRASIL 200' }),
    ]),
  );
  const resumo = resumoDaCarteira(pedidos);
  assert.equal(resumo.total, 3);
  assert.equal(resumo.pis, 2);
  assert.equal(resumo.pedidos.length, 3);

  const paginas = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;
  assert.equal(paginas(await gerarPisDaCarteira(pedidos, [])), 2);
  // um pedido escolhido sai mesmo sendo repetido
  assert.equal(paginas(await gerarPisDaCarteira(pedidos, ['11111111'])), 1);
  await assert.rejects(gerarPisDaCarteira(pedidos, ['99999999']), /nenhum pedido/);
});

test('recusa um PDF que não é o de pedidos', () => {
  assert.throws(() => lerPaginasPi(['qualquer coisa']), /não é o de pedidos/);
});

test('pedido com duas cargas soma os dois totais e mostra as duas datas', () => {
  const segunda = ['02 17/12/2026 10/12/2026 Não 26000001 \t5', ITEM_KG, 'PESOS ESTIMADOS - Líquido: 6.500,000', '133.250,000 \t0,00'].join('\n');
  const [p] = lerPaginasPi([`${pagina()}\n${segunda}`]);
  assert.equal(p.itens.length, 2);
  assert.equal(p.totalValor, 266500);
  assert.equal(p.totalKg, 13000);
  assert.equal(p.embarque, '07/12/2026, 10/12/2026');
  assert.equal(p.entrega, '11/12/2026, 17/12/2026');
  assert.deepEqual(p.avisos, []);
});

test('um PDF malfeito não prende o servidor na leitura dos itens', () => {
  // linhas no limite de tamanho, só com números ou só com espaços depois do começo de um item
  const linhas = [...Array(1500).fill(`01 ${'1'.repeat(490)}`), ...Array(1500).fill(`01 1${' '.repeat(480)}x`)];
  const inicio = Date.now();
  lerPaginasPi([`${pagina()}\n${linhas.join('\n')}`]);
  assert.ok(Date.now() - inicio < 1500, `levou ${Date.now() - inicio} ms`);
});
