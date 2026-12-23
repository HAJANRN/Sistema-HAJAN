import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  agruparPedidos,
  extrairPedidos,
  numeroBr,
  prazoTexto,
} from '../server/parsers/pedidoJbs.js';
import {
  ESC_PADRAO,
  alteracoesDoPedido,
  analisarRelatorio,
  categoriaPermitidaCaixaria,
  clienteEscDoRepresentante,
  emitidoDoPayload,
  entregaDePedidoJbs,
  inferirProdutoJbs,
  instrucoesDoPdf,
  instrucoesDoRelatorio,
  montarPedidoInstrucao,
  montarTodasInstrucoes,
  proximoNumeroSerie,
  rotuloCategorias,
  serieDoPedido,
  statusPedidoHajan,
} from '../server/emissor/emissorJbsMontagem.js';
import { aplicarJbs, estadoInicial, paraPayloadApi, pedidoDe, reduzir } from '../src/emissor/estado.ts';
import type { BaseEmissor, PedidoJbs } from '../src/emissor/tipos.ts';

import { cadastro, montarPdf, paginaPedido, pedidoNosso, pedidoOutroRep, type Dados } from './jbsPdf.ts';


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
  // o número da instrução vai em cada entrega, para sair no PDF do pedido
  assert.ok(montado.entregas.every((e: { instrucao?: string }) => e.instrucao === '90000001'));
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
  // a prévia mostra quem recebe a carga do outro representante; a nossa não repete o cliente
  assert.equal(montado.linhas[1].clienteFinal, 'DISTRIBUIDOR EXEMPLO (7000001)');
  assert.equal(montado.linhas[0].clienteFinal, undefined);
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
  assert.equal(proximoNumeroSerie('CHQ', []), '1');
  assert.equal(proximoNumeroSerie('CHQ', [1, 4]), '5');
  assert.equal(proximoNumeroSerie('SPG', []), '001');
  assert.equal(proximoNumeroSerie('SPG', [7]), '008');
  assert.equal(proximoNumeroSerie('CXS', []), '');
  assert.equal(rotuloCategorias(cadastro, [{ produtos: [] }]), 'PÇS');
});

test('relatório: grupos, instruções CXS e situação', () => {
  const cadastroCxs = {
    ...cadastro,
    produtos: cadastro.produtos.map((produto) => ({ ...produto, categoria: 'CXS' })),
  };
  const pedidos = extrairPedidos(montarPdf([paginaPedido(pedidoNosso)]));
  const analise = analisarRelatorio(cadastroCxs, pedidos, []);
  assert.equal(analise.total, 1);
  assert.equal(analise.grupos.length, 1);
  assert.match(analise.grupos[0].rotulo, /Embarque 27\/11\/2026 → entrega 04\/12\/2026 · ITB · Inst\. Filial 500001/);
  assert.equal(analise.grupos[0].status.tipo, 'pendente');
  assert.equal(analise.grupos[0].linhas[0].peso, 1500 + 30 * 110);
  assert.deepEqual(analise.instrucoes.map((i: { instrucao: string }) => i.instrucao), ['90000001']);
});

test('automação da caixaria inclui CHQ, CXS e SPG, e ignora PÇS', () => {
  for (const categoria of ['CHQ', 'CXS', 'SPG']) {
    const baseCategoria = {
      ...cadastro,
      produtos: cadastro.produtos.map((produto) =>
        produto.codigo === '372367' ? { ...produto, categoria } : produto,
      ),
    };
    const pedidos = extrairPedidos(
      montarPdf([
        paginaPedido({
          ...pedidoNosso,
          itens: [['372367', 'CUPIM BOVINO CONGELADO', '1.500,00', 'KG', '29,00']],
        }),
      ]),
    );
    const analise = analisarRelatorio(baseCategoria, pedidos, []);
    assert.equal(analise.grupos[0]?.categoria, categoria);
    assert.equal(analise.instrucoes.length, 1);
    assert.equal(categoriaPermitidaCaixaria(categoria), true);
  }

  const pedidosPcs = extrairPedidos(
    montarPdf([
      paginaPedido({
        ...pedidoNosso,
        itens: [['8000', 'TRASEIRO VACA', '30,00', 'PC', '20,50']],
      }),
    ]),
  );
  const analisePcs = analisarRelatorio(cadastro, pedidosPcs, []);
  assert.equal(analisePcs.grupos.length, 0);
  assert.equal(instrucoesDoRelatorio(cadastro, pedidosPcs).length, 0);
  assert.match(analisePcs.ignorados[0].motivo, /somente CHQ, CXS e SPG/);

  const pedidosMisturados = extrairPedidos(montarPdf([paginaPedido(pedidoNosso)]));
  const analiseMista = analisarRelatorio(cadastro, pedidosMisturados, []);
  assert.equal(analiseMista.grupos.length, 0);
  assert.equal(instrucoesDoRelatorio(cadastro, pedidosMisturados).length, 0);
  assert.match(analiseMista.ignorados[0].motivo, /CXS-PÇS/);

  assert.equal(categoriaPermitidaCaixaria('CXS-PÇS'), false);
  assert.equal(serieDoPedido('CHQ'), 'CHQ', 'CHQ tem sequência independente');
});

test('infere cadastro automático de Jerked Beef e avisa quando categoria ou peso são ambíguos', () => {
  const inferencia = inferirProdutoJbs({
    codigo: '370492',
    descricao: 'JERKED BEEF FRIBOI 20X500G',
    un: 'CXS',
  });
  assert.deepEqual(inferencia.produto, {
    codigo: '370492',
    descricao: 'JERKED BEEF FRIBOI 20X500G',
    categoria: 'CHQ',
    unidade: 'cx',
    peso_padrao: 10,
    estado_fisico: 'CHARQUE',
    linha_marca: 'FRIBOI',
  });
  const embalagemDeCincoQuilos = inferirProdutoJbs(
    { codigo: '369786', descricao: 'JERKED BEEF 6 X 5 KG', un: 'CXS' },
    'CHQ',
  );
  assert.equal(embalagemDeCincoQuilos.produto?.peso_padrao, 30);

  const categoriaAmbigua = inferirProdutoJbs({
    codigo: '123',
    descricao: 'PRODUTO NOVO 20X500G',
    un: 'CXS',
  });
  assert.equal(categoriaAmbigua.produto, null);
  assert.match(categoriaAmbigua.motivo, /categoria/);

  const categoriaForaDaCaixaria = inferirProdutoJbs(
    { codigo: '125', descricao: 'PRODUTO 6X5KG', un: 'CXS' },
    'PÇS',
  );
  assert.equal(categoriaForaDaCaixaria.produto, null);

  const pesoAmbiguo = inferirProdutoJbs({
    codigo: '124',
    descricao: 'JERKED BEEF',
    un: 'CXS',
  });
  assert.equal(pesoAmbiguo.produto, null);
  assert.match(pesoAmbiguo.motivo, /peso/);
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

test('o formulário sugere e troca o próximo número quando a categoria muda', () => {
  const baseComSequencias = {
    ...base,
    proximosNumeros: { CXS: '3000', 'PÇS': '2000', CHQ: '1', SPG: '001' },
    produtos: [
      ...base.produtos,
      { ...base.produtos[0], codigo: 'SPG1', categoria: 'SPG' },
    ],
  };
  const inicial = estadoInicial({
    ...baseComSequencias,
    produtos: baseComSequencias.produtos.map((produto, indice) => ({
      ...produto,
      categoria: indice === 0 ? 'CHQ' : 'SPG',
    })),
  });
  assert.equal(inicial.dados.numero, '1');

  const proximo = reduzir(inicial, {
    tipo: 'produtoDoCatalogo',
    entregaId: inicial.entregas[0].id,
    produtoId: inicial.entregas[0].produtos[0].id,
    produto: baseComSequencias.produtos[1],
  });
  assert.equal(proximo.dados.numero, '001');

  const manual = reduzir({ ...inicial, dados: { ...inicial.dados, numero: '77' } }, {
    tipo: 'produtoDoCatalogo',
    entregaId: inicial.entregas[0].id,
    produtoId: inicial.entregas[0].produtos[0].id,
    produto: baseComSequencias.produtos[1],
  });
  assert.equal(manual.dados.numero, '77');

  const semSerie = estadoInicial({
    ...baseComSequencias,
    proximoNumero: '3834',
    proximosNumeros: { ...baseComSequencias.proximosNumeros, CXS: '' },
    produtos: baseComSequencias.produtos.map((produto, indice) => ({
      ...produto,
      categoria: indice === 0 ? 'CXS' : 'SPG',
    })),
  });
  assert.equal(semSerie.dados.numero, '3834');
});

test('o envio do pedido leva os dados da JBS de cada entrega', () => {
  const estado = aplicarJbs(estadoInicial(base), pedidoJbs, true, base);
  const corpo = paraPayloadApi(pedidoDe(estado));
  assert.deepEqual(corpo.entregas[0].jbs, { pedido_jbs: '80000001', inst_filial: '500001' });
  assert.deepEqual(corpo.entregas[1].jbs, { pedido_jbs: '80000002', cliente_jbs: 'EXEMPLO (7000001)' });
  const semJbs = paraPayloadApi(pedidoDe(estadoInicial(base)));
  assert.equal('jbs' in semJbs.entregas[0], false);
});

test('PDF com duas instruções: lista as duas e monta cada uma sem avisos da outra', () => {
  const pedidos = extrairPedidos(
    montarPdf([
      paginaPedido(pedidoNosso),
      paginaPedido({ ...pedidoNosso, numero: '80000009', instrucao: '90000002', instFilial: '500002' }),
    ]),
  );
  assert.deepEqual(instrucoesDoPdf(pedidos), [
    { instrucao: '90000001', instFilial: '500001' },
    { instrucao: '90000002', instFilial: '500002' },
  ]);
  const segunda = montarPedidoInstrucao(cadastro, pedidos, { instrucao: '90000002', instFilial: '500002' });
  assert.equal(segunda.instrucao, '90000002');
  assert.equal(segunda.entregas.length, 1);
  assert.ok(!segunda.avisos.some((a: string) => /mais de uma instrução|não é desta instrução/.test(a)));
  assert.equal(montarPedidoInstrucao(cadastro, pedidos, { instrucao: '1', instFilial: '1' }), null);
  assert.deepEqual(
    montarTodasInstrucoes(cadastro, pedidos).map((m: { instrucao: string }) => m.instrucao),
    ['90000001', '90000002'],
  );
  // sem escolha continua como antes: escolhe uma e avisa
  assert.ok(montarPedidoInstrucao(cadastro, pedidos).avisos.some((a: string) => a.startsWith('O PDF tem mais de uma instrução')));
});

test('botão "Atualizar o pedido" na carga do relatório deixa o pedido feito igual a ela', async () => {
  const { aplicarMontadoAoClone } = await import('../server/emissor/atualizarPedidoJbs.js' as string);
  const cadastroCxs = { ...cadastro, produtos: cadastro.produtos.map((produto) => ({ ...produto, categoria: 'CXS' })) };
  const [grupo] = analisarRelatorio(cadastroCxs, extrairPedidos(montarPdf([paginaPedido(pedidoNosso)])), []).grupos;
  const antigo = {
    numero: '3884',
    unidade: grupo.unidade,
    data_embarque: '01/11/2026',
    data_entrega: '08/11/2026',
    entregas: grupo.entregas.map((e: Record<string, unknown>) => ({ ...e, inst_filial: '400000', placa: 'AAA-1A11', motorista: 'OUTRO' })),
  };
  const { clone, trocas } = aplicarMontadoAoClone(antigo, grupo);
  assert.ok(trocas.some((t: { campo: string }) => t.campo === 'Inst. Filial'));
  assert.equal(clone.data_embarque, grupo.data_embarque);
  assert.equal(clone.entregas[0].inst_filial, grupo.entregas[0].inst_filial);
  assert.deepEqual(aplicarMontadoAoClone(clone, grupo).trocas, []);
});

// Um pedido JBS dividido em duas cargas: a parte de 500001 está no pedido HAJAN, a de 600002 não.
const entregaFeita = { pedido_jbs: '80000001', inst_filial: '500001', placa: 'QHZ2474', motorista: 'VANDERLEI', transportadora: 'TOMBINI', produtos: [{ codigo: '353101', qtd: 8400, preco: 1 }] };
const entregaSemItens = { pedido_jbs: '80000002', inst_filial: '500001', placa: 'RQE4C92', motorista: 'JOAO', transportadora: 'GARCIA', produtos: [] };
const feito = (entregas: object[]) => emitidoDoPayload('3884', { numero: '3884', categoria: 'CXS', unidade: 'ARA - ARAPUTANGA', data_embarque: '18/12/2026', data_entrega: '25/12/2026', entregas });
const carga = (instFilial: string, outra: string) => ({
  instFilial,
  pedidosJbs: ['80000001'],
  outrasCargas: { 80000001: [outra] },
  unidade: 'ARA',
  embarque: '18/12/2026',
  entrega: '25/12/2026',
  placas: ['QHZ2474'],
  motoristas: ['VANDERLEI'],
  transportadoras: ['TOMBINI'],
});

test('carro é comparado com a entrega do pedido JBS, não com outra entrega da mesma Inst. Filial', () => {
  assert.deepEqual(alteracoesDoPedido(carga('500001', '600002'), [feito([entregaFeita, entregaSemItens])]), []);
});

test('a outra metade de um pedido JBS dividido não conta como pedido feito nem como mudança', () => {
  const emitidos = [feito([entregaFeita])];
  const outra = { ...carga('600002', '500001'), embarque: '26/12/2026', entrega: '02/01/2027' };
  assert.equal(statusPedidoHajan(outra, emitidos).tipo, 'pendente');
  assert.deepEqual(alteracoesDoPedido(outra, emitidos), []);
});

test('Inst. Filial trocada de verdade (a antiga sumiu do relatório) continua avisando', () => {
  const troca = { ...carga('700007', ''), outrasCargas: {} };
  const [alteracao] = alteracoesDoPedido(troca, [feito([entregaFeita])]);
  assert.ok(alteracao.itens.some((i: { tipo: string }) => i.tipo === 'instfilial'));
});

test('"Atualizar o pedido" não passa a entrega de uma carga para a outra metade dela', async () => {
  const { aplicarMontadoAoClone } = await import('../server/emissor/atualizarPedidoJbs.js' as string);
  const clone = { numero: '3884', data_embarque: '18/12/2026', data_entrega: '25/12/2026', unidade: 'ARA', entregas: [entregaFeita] };
  const montado = { instFilial: '600002', outrasCargas: { 80000001: ['500001'] }, unidade: 'ARA', data_embarque: '26/12/2026', data_entrega: '02/01/2027', entregas: [{ ...entregaFeita, inst_filial: '600002' }] };
  const { entregasDaInstrucao } = await import('../server/emissor/pedidoAtualizadoPelaJbs.js' as string);
  assert.equal(entregasDaInstrucao(clone, { instFilial: '600002', pedidosJbs: ['80000001'], outrasCargas: montado.outrasCargas }).size, 0);
  assert.equal(aplicarMontadoAoClone(clone, montado).clone.entregas[0].inst_filial, '500001');
});

test('o relatório diz em que outras Inst. Filial cada pedido JBS da carga também está', () => {
  const pedidos = extrairPedidos(montarPdf([paginaPedido(pedidoNosso)]));
  const [primeira] = pedidos[0].cargas;
  pedidos[0].cargas.push({ ...primeira, inst_filial: '600002', instrucao: '90000002' });
  const cadastroCxs = { ...cadastro, produtos: cadastro.produtos.map((produto) => ({ ...produto, categoria: 'CXS' })) };
  const analise = analisarRelatorio(cadastroCxs, pedidos, []);
  const grupo = analise.grupos.find((g: { instFilial: string }) => g.instFilial === '600002');
  assert.deepEqual(grupo.outrasCargas, { [pedidos[0].numero]: [primeira.inst_filial] });
  assert.deepEqual(montarPedidoInstrucao(cadastroCxs, pedidos, { instrucao: '90000002', instFilial: '600002' }).outrasCargas, grupo.outrasCargas);
});

// Duas cargas do relatório no mesmo pedido HAJAN: um aviso só e uma correção só.
const entregaDaCarga = (instFilial: string, qtd: number, placa: string) => ({ pedido_jbs: '80000001', inst_filial: instFilial, placa, produtos: [{ codigo: '353101', qtd, preco: 1 }] });
const montadoDaCarga = (instFilial: string, outra: string, qtd: number, entrega: string) => ({
  instFilial, outrasCargas: { 80000001: [outra] }, unidade: 'ARA - ARAPUTANGA', data_embarque: '18/12/2026', data_entrega: entrega,
  entregas: [entregaDaCarga(instFilial, qtd, 'QHZ2474')],
});

test('a correção junta as cargas do pedido de uma vez, sem trocar uma pela outra', async () => {
  const { aplicarMontadosAoClone } = await import('../server/emissor/atualizarPedidoJbs.js' as string);
  const clone = { numero: '3884', unidade: 'ARA - ARAPUTANGA', data_embarque: '18/12/2026', data_entrega: '25/12/2026', entregas: [entregaDaCarga('600002', 9600, 'RQE4C92')] };
  const montados = [montadoDaCarga('500001', '600002', 8400, '25/12/2026'), montadoDaCarga('600002', '500001', 9600, '02/01/2027')];
  const r = aplicarMontadosAoClone(clone, montados);
  assert.deepEqual(r.clone.entregas.map((e: { inst_filial: string; placa: string; produtos: { qtd: number }[] }) => [e.inst_filial, e.produtos[0].qtd, e.placa]).sort(), [['500001', 8400, 'QHZ2474'], ['600002', 9600, 'QHZ2474']]);
  // as cargas têm entregas em dias diferentes: a data do pedido, que é a de uma delas, fica
  assert.equal(r.clone.data_entrega, '25/12/2026');
  assert.deepEqual(aplicarMontadosAoClone(r.clone, montados).trocas, []);
});

test('cargas do mesmo pedido mostram um aviso só, sem datas ou produtos de uma contra a outra', () => {
  const pedidos = extrairPedidos(montarPdf([paginaPedido(pedidoNosso)]));
  pedidos[0].placa = 'QHZ2474';
  const [primeira] = pedidos[0].cargas;
  pedidos[0].cargas.push({ ...primeira, inst_filial: '600002', instrucao: '90000002', dt_entrega: '11/12/2026' });
  const cadastroCxs = { ...cadastro, produtos: cadastro.produtos.map((produto) => ({ ...produto, categoria: 'CXS' })) };
  const grupos = analisarRelatorio(cadastroCxs, pedidos, []).grupos;
  const clone = { numero: '3884', categoria: 'CXS', unidade: grupos[0].unidade, data_embarque: grupos[0].data_embarque, data_entrega: grupos[0].data_entrega, entregas: grupos.flatMap((g: { entregas: object[] }) => g.entregas) };
  const certo = analisarRelatorio(cadastroCxs, pedidos, [emitidoDoPayload('3884', clone)]).grupos;
  assert.deepEqual(certo.map((g: { status: { alteracoes: object[] } }) => g.status.alteracoes), [[], []]);
  const atrasado = { ...clone, entregas: clone.entregas.map((e: Record<string, unknown>) => ({ ...e, placa: 'AAA1A11' })) };
  const [a, b] = analisarRelatorio(cadastroCxs, pedidos, [emitidoDoPayload('3884', atrasado)]).grupos;
  assert.deepEqual(a.status.alteracoes, b.status.alteracoes);
  assert.equal(a.status.alteracoes.length, 1);
});
