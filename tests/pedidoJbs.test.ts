import assert from 'node:assert/strict';
import { test } from 'node:test';
import zlib from 'node:zlib';
import {
  agruparPedidos,
  extrairPedidos,
  numeroBr,
  prazoTexto,
} from '../server/parsers/pedidoJbs.js';
import {
  ESC_PADRAO,
  analisarRelatorio,
  clienteEscDoRepresentante,
  emitidoDoPayload,
  entregaDePedidoJbs,
  montarPedidoInstrucao,
  proximoNumeroSerie,
  rotuloCategorias,
  statusPedidoHajan,
} from '../server/emissorJbsMontagem.js';
import { aplicarJbs, estadoInicial, paraPayloadApi, pedidoDe } from '../src/emissor/estado.ts';
import type { BaseEmissor, PedidoJbs } from '../src/emissor/tipos.ts';

// ---------------------------------------------------------------------------
// PDF sintético no layout do "Pedido Comercial" (os PDFs reais têm dados de clientes)
// ---------------------------------------------------------------------------

type Trecho = [number, number, string];

const escapar = (texto: string) => texto.replace(/([()\\])/g, '\\$1');

function conteudo(trechos: Trecho[]): string {
  return trechos
    .map(([x, y, texto]) => `BT /F1 8 Tf 1 0 0 1 ${x} ${y} Tm (${escapar(texto)}) Tj ET`)
    .join('\n');
}

/** PDF mínimo: a 1ª página comprimida (FlateDecode), as outras sem filtro. */
function montarPdf(paginas: Trecho[][]): Buffer {
  const objetos: Buffer[] = [];
  const kids: string[] = [];
  const corpo = (n: number, texto: string | Buffer) =>
    Buffer.concat([Buffer.from(`${n} 0 obj\n`, 'latin1'), Buffer.isBuffer(texto) ? texto : Buffer.from(texto, 'latin1'), Buffer.from('\nendobj\n', 'latin1')]);
  objetos.push(corpo(1, '<< /Type /Catalog /Pages 2 0 R >>'));
  objetos.push(corpo(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'));
  let numero = 4;
  paginas.forEach((trechos, indice) => {
    const pagina = numero;
    const stream = numero + 1;
    numero += 2;
    kids.push(`${pagina} 0 R`);
    objetos.push(corpo(pagina, `<< /Type /Page /Parent 2 0 R /Contents ${stream} 0 R >>`));
    const texto = Buffer.from(conteudo(trechos), 'latin1');
    const dados = indice === 0 ? zlib.deflateSync(texto) : texto;
    const filtro = indice === 0 ? ' /Filter /FlateDecode' : '';
    objetos.push(
      corpo(
        stream,
        Buffer.concat([
          Buffer.from(`<< /Length ${dados.length}${filtro} >>\nstream\n`, 'latin1'),
          dados,
          Buffer.from('\nendstream', 'latin1'),
        ]),
      ),
    );
  });
  objetos.splice(
    1,
    0,
    corpo(2, `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} /Resources << /Font << /F1 3 0 R >> >> >>`),
  );
  return Buffer.concat([Buffer.from('%PDF-1.4\n', 'latin1'), ...objetos, Buffer.from('trailer\n<< /Root 1 0 R >>\n%%EOF', 'latin1')]);
}

interface Dados {
  numero: string;
  operacao: number;
  terceiro: string;
  logistica?: string;
  escala: string;
  instrucao?: string;
  instFilial?: string;
  unidade?: string;
  embarque?: string;
  entrega?: string;
  itens?: [string, string, string, string, string][];
  bruto?: string;
  representante: string;
  prazo?: string;
  observacao?: string;
}

function paginaPedido(d: Dados): Trecho[] {
  const t: Trecho[] = [
    [20, 10, `Pedido Comercial - Nº ${d.numero}`],
    [20, 20, `Operação Comercial: ${d.operacao} - Venda`],
    [20, 30, 'Terceiro'],
    [60, 30, d.terceiro],
    [20, 40, 'Situação:'],
    [80, 40, 'Liberado'],
    [20, 50, 'Carga'],
    [100, 50, 'Dt Entrega'],
    [160, 50, 'Dt Embarque'],
    [220, 50, 'Instrução'],
    [280, 50, 'Dt Instrução'],
    [340, 50, 'Inst.Filial'],
    [400, 50, 'Ped.Filial'],
    [460, 50, 'Emp.Filial'],
    [540, 50, 'Escala'],
    [60, 60, '01'],
    [100, 60, d.entrega ?? '04/12/2026'],
    [160, 60, d.embarque ?? '27/11/2026'],
    [220, 60, d.instrucao ?? '90000001'],
    [280, 60, '26/11/2026'],
    [340, 60, d.instFilial ?? '500001'],
    [400, 60, '500002'],
    [460, 60, `182 - ${d.unidade ?? 'ITB'}`],
    [540, 60, d.escala],
    [20, 70, 'Item'],
    [60, 70, 'Produto'],
  ];
  if (d.logistica) t.push([560, 30, 'Terceiro Logística'], [640, 30, d.logistica]);
  (d.itens ?? []).forEach(([codigo, descricao, qtde, un, preco], i) => {
    const y = 80 + i * 4;
    t.push([20, y, String(i + 1).padStart(2, '0')], [55, y, codigo], [100, y, descricao], [390, y, qtde], [440, y, un], [470, y, preco]);
  });
  t.push(
    [20, 100, 'PESOS ESTIMADOS - Líquido:'],
    [160, 100, '1.000,00'],
    [300, 100, `- Bruto: ${d.bruto ?? '1.050,500'}`],
    [20, 110, 'Representante:'],
    [100, 110, d.representante],
    [20, 120, 'Vencimento'],
    [70, 130, d.prazo ?? '28'],
    [700, 130, d.observacao ?? 'ENTREGAR CEDO'],
    [20, 140, 'Digitador'],
  );
  return t;
}

const NOSSO = '1677169 - HAJAN COMERCIO E REPRESENTACOES';

const pedidoNosso: Dados = {
  numero: '80000001',
  operacao: 3,
  terceiro: '7000002 - CLIENTE TESTE',
  logistica: '7000003 - DESTINO TESTE',
  escala: '1',
  itens: [
    ['372367', 'CUPIM BOVINO CONGELADO', '1.500,00', 'KG', '29,00'],
    ['8000', 'TRASEIRO VACA', '30,00', 'PC', '20,50'],
  ],
  representante: NOSSO,
  prazo: '28',
};

const pedidoOutroRep: Dados = {
  numero: '80000002',
  operacao: 9,
  terceiro: '7000001 - DISTRIBUIDOR EXEMPLO',
  escala: '3',
  bruto: '839,930',
  representante: '999 - REP MARIA SOUZA',
};

test('lê o Pedido Comercial: cabeçalho, carga, itens, pesos, representante e prazo', () => {
  const [pedido] = extrairPedidos(montarPdf([paginaPedido(pedidoNosso)]));
  assert.equal(pedido.numero, '80000001');
  assert.equal(pedido.operacao, 3);
  assert.equal(pedido.terceiro_codigo, '7000002');
  assert.equal(pedido.terceiro_nome, 'CLIENTE TESTE');
  assert.equal(pedido.logistica_codigo, '7000003');
  assert.equal(pedido.situacao, 'Liberado');
  assert.deepEqual(
    { ...pedido.cargas[0], itens: pedido.cargas[0].itens.length },
    {
      carga: '01',
      dt_entrega: '04/12/2026',
      dt_embarque: '27/11/2026',
      instrucao: '90000001',
      dt_instrucao: '26/11/2026',
      inst_filial: '500001',
      ped_filial: '500002',
      emp_filial: '182',
      unidade: 'ITB',
      escala: '1',
      itens: 2,
      peso_liquido: 1000,
      peso_bruto: 1050.5,
    },
  );
  assert.deepEqual(
    pedido.itens.map((i: { codigo: string; qtde: number; un: string; preco: number }) => [i.codigo, i.qtde, i.un, i.preco]),
    [
      ['372367', 1500, 'KG', 29],
      ['8000', 30, 'PC', 20.5],
    ],
  );
  assert.equal(pedido.representante_codigo, '1677169');
  assert.deepEqual(pedido.prazo_dias, [28]);
  assert.deepEqual(pedido.observacoes, ['ENTREGAR CEDO']);
});

test('página sem título continua o pedido anterior', () => {
  const continuacao = paginaPedido(pedidoNosso).filter(([, y]) => y !== 10);
  const pedidos = extrairPedidos(montarPdf([paginaPedido(pedidoNosso), continuacao]));
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].itens.length, 4);
  assert.equal(pedidos[0].peso_bruto, 2101);
});

test('número brasileiro, prazo e agrupamento pela Escala', () => {
  assert.equal(numeroBr('1.234,56'), 1234.56);
  assert.equal(numeroBr(''), null);
  assert.equal(numeroBr('abc'), null);
  assert.equal(prazoTexto([30, 30, 45, 0]), '30/45 dias');
  assert.equal(prazoTexto([]), '');

  const pedidos = extrairPedidos(
    montarPdf([
      paginaPedido({ ...pedidoNosso, numero: '3', escala: '2' }),
      paginaPedido({ ...pedidoNosso, numero: '1', escala: '' }),
      paginaPedido({ ...pedidoNosso, numero: '2', escala: '1' }),
      paginaPedido({ ...pedidoNosso, numero: '4', operacao: 1, escala: '1' }),
      paginaPedido({ ...pedidoNosso, numero: '5', unidade: 'MTZ', escala: '1' }),
    ]),
  );
  const { grupos, ignorados } = agruparPedidos(pedidos);
  assert.equal(grupos.length, 1);
  assert.deepEqual(grupos[0].pedidos.map((p: { numero: string }) => p.numero), ['2', '3', '1']);
  assert.deepEqual(
    ignorados.map(([p, motivo]: [{ numero: string }, string]) => [p.numero, motivo]),
    [
      ['4', 'Operação 1 não é emitida pelo app'],
      ['5', 'unidade MTZ ignorada'],
    ],
  );
});

// ---------------------------------------------------------------------------
// Montagem do pedido HAJAN
// ---------------------------------------------------------------------------

const cadastro = {
  clientes: [
    { codigo: '7000002', nome: 'CLIENTE TESTE (7000002)', prazo: '21 dias' },
    { codigo: '7000003', nome: 'DESTINO TESTE (7000003)', prazo: '' },
    { codigo: '0', nome: 'ESC JBS - Kassius (0)', prazo: '' },
    { codigo: '0', nome: 'ESC JBS Natal - Rep Maria (0)', prazo: '' },
    { codigo: '0', nome: 'ESC JBS Natal (0)', prazo: '' },
  ],
  produtos: [
    { codigo: '372367', descricao: 'Cupim Congelado', unidade: 'kg', peso: 1, categoria: 'CXS' },
    { codigo: '8000', descricao: 'Traseiro Vaca kg', unidade: 'kg', peso: 1, categoria: 'PÇS' },
    { codigo: '-8000', descricao: 'Traseiro Vaca', unidade: 'pç', peso: 110, categoria: 'PÇS' },
  ],
  unidades: [{ sigla: 'ITB', nome: 'ITUIUTABA', rotulo: 'ITB - ITUIUTABA' }],
};

test('entrega do pedido JBS: cliente, destino, código negativo para peça e prazo da JBS', () => {
  const [pedido] = extrairPedidos(montarPdf([paginaPedido(pedidoNosso)]));
  const { entrega, avisos } = entregaDePedidoJbs(cadastro, pedido, pedido.cargas[0]);
  assert.deepEqual(avisos, []);
  assert.equal(entrega.cliente, 'CLIENTE TESTE (7000002)');
  assert.equal(entrega.destino, 'DESTINO TESTE (7000003)');
  assert.equal(entrega.operacao, 3);
  assert.deepEqual(
    entrega.produtos.map((p: { codigo: string; qtd: number; peso: number; prazo: string }) => [p.codigo, p.qtd, p.peso, p.prazo]),
    [
      ['372367', 1500, 1, '28 dias'],
      ['-8000', 30, 110, '28 dias'],
    ],
  );
  assert.equal(entrega.pedido_jbs, '80000001');
  assert.equal(entrega.inst_filial, '500001');
});

test('cliente e produto fora do cadastro viram aviso', () => {
  const [pedido] = extrairPedidos(
    montarPdf([paginaPedido({ ...pedidoNosso, terceiro: '1 - NOVO', itens: [['999', 'X', '1,00', 'KG', '1,00']] })]),
  );
  const { entrega, avisos } = entregaDePedidoJbs(cadastro, pedido);
  assert.equal(entrega.cliente, 'NOVO (1)');
  assert.deepEqual(avisos, [
    '80000001: cliente NOVO (1) não está no cadastro.',
    '80000001: produto 999 - X não está no cadastro.',
    '80000001: nenhum item foi reconhecido.',
  ]);
});

test('ESC do representante: mais palavras em comum vence; sem ESC, nenhum', () => {
  assert.equal(clienteEscDoRepresentante(cadastro, 'REP MARIA SOUZA'), 'ESC JBS Natal - Rep Maria (0)');
  assert.equal(clienteEscDoRepresentante(cadastro, 'FULANO'), null);
});

test('instrução fechada: Escala, ESC com peso bruto e aviso de escala faltando', () => {
  const pedidos = extrairPedidos(
    montarPdf([paginaPedido(pedidoOutroRep), paginaPedido(pedidoNosso), paginaPedido({ ...pedidoOutroRep, numero: '7', representante: '5 - FULANO', escala: '' })]),
  );
  const montado = montarPedidoInstrucao(cadastro, pedidos);
  assert.ok(montado);
  assert.equal(montado.instrucao, '90000001');
  assert.equal(montado.unidade, 'ITB - ITUIUTABA');
  assert.deepEqual(
    montado.entregas.map((e: { cliente: string; peso_manual?: number }) => [e.cliente, e.peso_manual ?? null]),
    [
      ['CLIENTE TESTE (7000002)', null],
      ['ESC JBS Natal - Rep Maria (0)', 839.93],
      [ESC_PADRAO, 839.93],
    ],
  );
  assert.equal(montado.entregas[1].cliente_jbs, 'DISTRIBUIDOR EXEMPLO (7000001)');
  assert.equal(montado.categoria, 'CXS-PÇS');
  assert.equal(montado.observacao, 'ENTREGAR CEDO');
  assert.ok(montado.avisos.includes('Escala(s) 2 não estão no PDF; confira se falta alguma entrega.'));
  assert.ok(montado.avisos.some((a: string) => a.startsWith('Sem ESC no cadastro para o representante FULANO')));
  assert.equal(montarPedidoInstrucao(cadastro, []), null);
});

test('situação do pedido HAJAN: gerado pelo nº JBS ou Inst. Filial, provável pelas datas', () => {
  const emitidos = [
    emitidoDoPayload('3836', {
      unidade: 'ITB - ITUIUTABA',
      data_embarque: '27/11/2026',
      data_entrega: '04/12/2026',
      entregas: [{ pedido_jbs: '80000001' }],
    }),
    emitidoDoPayload('3837', { unidade: 'ITB - X', data_embarque: '01/12/2026', data_entrega: '05/12/2026', entregas: [] }),
  ];
  assert.deepEqual(statusPedidoHajan({ pedidosJbs: ['80000001'] }, emitidos), { tipo: 'gerado', numeros: ['3836'] });
  assert.deepEqual(
    statusPedidoHajan({ pedidosJbs: ['1'], unidade: 'ITB', embarque: '01/12/2026', entrega: '05/12/2026' }, emitidos),
    { tipo: 'provavel', numeros: ['3837'] },
  );
  assert.deepEqual(statusPedidoHajan({ pedidosJbs: ['1'] }, emitidos), { tipo: 'pendente', numeros: [] });
});

test('próximo número por série e rótulo de categorias', () => {
  assert.equal(proximoNumeroSerie('CXS', [3835, 2650, 120, 4000.5]), '3836');
  assert.equal(proximoNumeroSerie('PÇS', [3835, 2650]), '2651');
  assert.equal(proximoNumeroSerie('SPG', [7, 3835]), '008');
  assert.equal(proximoNumeroSerie('CXS', []), '');
  assert.equal(rotuloCategorias(cadastro, [{ produtos: [] }]), 'PÇS');
});

test('relatório: grupos, instruções CXS e situação', () => {
  const pedidos = extrairPedidos(montarPdf([paginaPedido(pedidoNosso)]));
  const analise = analisarRelatorio(cadastro, pedidos, []);
  assert.equal(analise.total, 1);
  assert.equal(analise.grupos.length, 1);
  assert.match(analise.grupos[0].rotulo, /Embarque 27\/11\/2026 → entrega 04\/12\/2026 · ITB · Inst\. Filial 500001/);
  assert.equal(analise.grupos[0].status.tipo, 'pendente');
  assert.equal(analise.grupos[0].linhas[0].peso, 1500 + 30 * 110);
  assert.deepEqual(analise.instrucoes.map((i: { instrucao: string }) => i.instrucao), ['90000001']);
});

// ---------------------------------------------------------------------------
// Formulário
// ---------------------------------------------------------------------------

const base: BaseEmissor = {
  revision: '1',
  proximoNumero: '3834',
  clientes: [
    { codigo: '7000002', nome: 'CLIENTE TESTE (7000002)', cnpj: '', cidade: '', uf: '', prazo: '21 dias', codigoCentralizador: '', centralizador: '', statusCliente: '', limite: 0, disponivel: 0 },
  ],
  produtos: [
    { codigo: '372367', descricao: 'Cupim Congelado', rotulo: '372367 - Cupim Congelado', unidade: 'kg', peso: 1, categoria: 'CXS' },
  ],
  unidades: [
    { sigla: 'MRB', nome: 'MARABÁ', rotulo: 'MRB - MARABÁ', critica: '' },
    { sigla: 'ITB', nome: 'ITUIUTABA', rotulo: 'ITB - ITUIUTABA', critica: '' },
  ],
  destinos: ['SEM DESTINO'],
};

const pedidoJbs: PedidoJbs = {
  numero: '3836',
  unidade: 'ITB - ITUIUTABA',
  sigla: 'ITB',
  instFilial: '500001',
  categoria: 'CXS',
  data_embarque: '27/11/2026',
  data_entrega: '04/12/2026',
  observacao: 'ENTREGAR CEDO',
  entregas: [
    {
      cliente: 'CLIENTE TESTE (7000002)',
      destino: '',
      operacao: 9,
      produtos: [{ codigo: '372367', descricao: 'Cupim Congelado', qtd: 1500, unidade: 'kg', peso: 1, preco: 29, prazo: '28 dias' }],
      pedido_jbs: '80000001',
      inst_filial: '500001',
    },
    { cliente: 'ESC JBS - Kassius (0)', destino: '', operacao: 9, produtos: [], peso_manual: 839.93, pedido_jbs: '80000002', cliente_jbs: 'EXEMPLO (7000001)' },
  ],
  avisos: [],
  linhas: [],
  status: { tipo: 'pendente', numeros: [] },
};

test('carregar com o próximo nº põe nº, A/C Kassius e local Natal; só carregar mantém', () => {
  const inicial = estadoInicial(base);
  const comNumero = aplicarJbs(inicial, pedidoJbs, true, base);
  assert.equal(comNumero.dados.numero, '3836');
  assert.equal(comNumero.dados.atencao, 'Kassius');
  assert.equal(comNumero.dados.unidade, 'ITB - ITUIUTABA');
  assert.equal(comNumero.dados.dataEmbarque, '2026-11-27');
  assert.equal(comNumero.dados.dataEntrega, '2026-12-04');
  assert.equal(comNumero.dados.dataEmissao, inicial.dados.dataEmissao);
  assert.equal(comNumero.dados.observacao, 'ENTREGAR CEDO');
  assert.equal(comNumero.entregas.length, 2);
  assert.equal(comNumero.entregas[1].pesoManual, 839.93);
  assert.deepEqual(comNumero.entregas[0].jbs, { pedido_jbs: '80000001', inst_filial: '500001' });

  const soEntregas = aplicarJbs(inicial, pedidoJbs, false, base);
  assert.equal(soEntregas.dados.numero, inicial.dados.numero);
  assert.equal(soEntregas.dados.atencao, inicial.dados.atencao);
  assert.equal(soEntregas.dados.unidade, 'ITB - ITUIUTABA');

  const semUnidade = aplicarJbs(inicial, { ...pedidoJbs, unidade: '' }, false, base);
  assert.equal(semUnidade.dados.unidade, inicial.dados.unidade);
});

test('o envio do pedido leva os dados da JBS de cada entrega', () => {
  const estado = aplicarJbs(estadoInicial(base), pedidoJbs, true, base);
  const corpo = paraPayloadApi(pedidoDe(estado));
  assert.deepEqual(corpo.entregas[0].jbs, { pedido_jbs: '80000001', inst_filial: '500001' });
  assert.deepEqual(corpo.entregas[1].jbs, { pedido_jbs: '80000002', cliente_jbs: 'EXEMPLO (7000001)' });
  const semJbs = paraPayloadApi(pedidoDe(estadoInicial(base)));
  assert.equal('jbs' in semJbs.entregas[0], false);
});
