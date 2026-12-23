import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anotarDestinoDasNotasFaturadas, comoNotaDoFaturamento, notasDasEntregas } from '../server/faturamento/notasDaEntrega.js';
import { invoicesForProduct } from '../src/types.ts';

const cadastro = [
  { codigo: '111', nome: 'REDE ALFA CENTRO (111)', cnpj: '11.111.111/0001-01' },
  { codigo: '112', nome: 'REDE ALFA PRAIA (112)', cnpj: '11.111.111/0002-02' },
  { codigo: '222', nome: 'LOJA BETA (222)', cnpj: '22.222.222/0001-22' },
];
const nota = (numero: number, documento: string, extra = {}) => ({
  numero: String(numero),
  serie: '1',
  casamento: `${numero}-1`,
  inst_filial: '900100',
  emissao: '2026-12-08T10:00:00-03:00',
  natureza: 'VENDA PROD  DO ESTABELEC',
  destinatario: `CLIENTE ${documento.slice(0, 2)}`,
  documento: documento.replace(/\D/g, ''),
  cidade: 'NATAL',
  uf: 'RN',
  valor: 100,
  peso_liquido: 500,
  ...extra,
});
const entrega = (seq: number, name: string, city: string, weightKg: number | null = null) => ({ seq, name, city, weightKg });
const pedido = (id: string, entregas: ReturnType<typeof entrega>[], extra = {}) => ({
  id, number: id, shipDate: '2026-12-07', instrucao: '900.100', entregas, ...extra,
});
const numeros = (mapa: ReturnType<typeof notasDasEntregas>, id: string, seq: number) =>
  (mapa.get(id)?.get(seq) ?? []).map((n) => n.number);

test('loja da mesma rede é escolhida pelo CNPJ do código, nunca a primeira da lista', () => {
  const p = pedido('1', [entrega(1, 'REDE ALFA CENTRO', '111'), entrega(2, 'REDE ALFA PRAIA', '112')]);
  const mapa = notasDasEntregas([p], [nota(10, cadastro[1].cnpj)], cadastro);
  assert.deepEqual(numeros(mapa, '1', 1), []);
  assert.deepEqual(numeros(mapa, '1', 2), ['10']);
});

test('pedido de PÇS (cidade no lugar do código) acha o CNPJ pelo nome exato do cadastro', () => {
  const p = pedido('1', [entrega(1, 'Loja Beta', 'NATAL RN')]);
  assert.deepEqual(numeros(notasDasEntregas([p], [nota(11, cadastro[2].cnpj)], cadastro), '1', 1), ['11']);
});

test('sem CNPJ que bata, nenhuma nota é atribuída', () => {
  const p = pedido('1', [entrega(1, 'CLIENTE SEM CADASTRO', '999'), entrega(2, 'ESC JBS', '0')]);
  assert.equal(notasDasEntregas([p], [nota(12, cadastro[0].cnpj)], cadastro).get('1'), undefined);
});

test('venda a ordem: a remessa leva à loja e o botão mostra o número da venda, como no faturamento', () => {
  const p = pedido('1', [entrega(1, 'LOJA BETA', '222')]);
  const venda = nota(20, '99999999000199', { natureza: 'Venda de Prod.Estab Venda a Ordem' });
  const remessa = nota(21, cadastro[2].cnpj, { natureza: 'Remessa de Merc.por conta e ordem tercVenda ord.' });
  const mapa = notasDasEntregas([p], [venda, remessa], cadastro);
  assert.deepEqual(numeros(mapa, '1', 1), ['20']);
});

test('pedido com venda e remessa identifica as duas notas lado a lado', () => {
  const p = pedido('2660', [entrega(1, 'SUP. PONTO KENTE ZONA NORTE', '3213557')], {
    shipDate: '2026-12-11',
    instrucao: '202.989',
  });
  const venda = nota(76806, '55955302000105', {
    inst_filial: '202989',
    emissao: '2026-12-11T18:33:25-03:00',
    natureza: 'Venda de Prod.Estab Venda a Ordem',
  });
  const remessa = nota(76807, '07973007000643', {
    inst_filial: '202989',
    emissao: '2026-12-11T18:32:48-03:00',
    natureza: 'Remessa de Merc.por conta e ordem tercVenda ord.',
  });
  const cadastroPontoKente = [
    { codigo: '3213557', nome: 'SUP. PONTO KENTE ZONA NORTE', cnpj: '07.973.007/0006-43', cidade: 'NATAL' },
  ];
  const ligadas = notasDasEntregas([p], [venda, remessa], cadastroPontoKente);
  const notaLigada = ligadas.get('2660')?.get(1)?.[0];
  assert.equal(notaLigada?.number, '76806');
  assert.deepEqual(notaLigada?.remessas, [{ number: '76807', series: '1' }]);
});

test('instrução dividida entre dois pedidos: a nota não aparece nos dois', () => {
  const a = pedido('1', [entrega(1, 'LOJA BETA', '222')]);
  const b = pedido('2', [entrega(1, 'REDE ALFA CENTRO', '111')]);
  const c = pedido('3', [entrega(1, 'REDE ALFA CENTRO', '111')]);
  const mapa = notasDasEntregas([a, b, c], [nota(30, cadastro[2].cnpj), nota(31, cadastro[0].cnpj)], cadastro);
  assert.deepEqual(numeros(mapa, '1', 1), ['30']);
  assert.deepEqual(numeros(mapa, '2', 1), []);
  assert.deepEqual(numeros(mapa, '3', 1), []);
});

test('mesma instrução e cliente em pedidos diferentes: data de embarque desempata a nota', () => {
  const primeiro = pedido('3843', [entrega(2, 'LINS COM. DIST. ALIMENTOS', 'MOSSORÓ')], {
    shipDate: '2026-12-09',
    instrucao: '669772',
  });
  const segundo = pedido('3865', [entrega(3, 'LINS COM. DIST. ALIMENTOS', 'MOSSORÓ')], {
    shipDate: '2026-12-07',
    instrucao: '669.772',
  });
  const nf = nota(298692, '40796153000101', {
    inst_filial: '669772',
    emissao: '2026-12-12T13:34:35-03:00',
    destinatario: 'LINS COMERCIAL DISTRIBUIDORA DE ALIMENTOS LTDA',
    cidade: 'MOSSORO',
    peso_liquido: 8004.414,
  });
  const mapa = notasDasEntregas([primeiro, segundo], [nf], []);

  assert.deepEqual(numeros(mapa, '3843', 2), ['298692']);
  assert.deepEqual(numeros(mapa, '3865', 3), []);
});

test('datas de embarque próximas não desempatam pedidos com a mesma instrução e cliente', () => {
  const primeiro = pedido('1', [entrega(1, 'LOJA BETA', '222')], {
    shipDate: '2026-12-12',
  });
  const segundo = pedido('2', [entrega(1, 'LOJA BETA', '222')], {
    shipDate: '2026-12-13',
  });
  const nf = nota(31, cadastro[2].cnpj, { emissao: '2026-12-12T10:00:00-03:00' });
  const mapa = notasDasEntregas([primeiro, segundo], [nf], cadastro);

  assert.deepEqual(numeros(mapa, '1', 1), []);
  assert.deepEqual(numeros(mapa, '2', 1), []);
});

test('mesma loja em duas entregas: cada nota vai para a entrega de peso mais próximo', () => {
  const p = pedido('1', [entrega(1, 'LOJA BETA', '222', 2000), entrega(2, 'LOJA BETA', '222', 500)]);
  const mapa = notasDasEntregas(
    [p],
    [nota(40, cadastro[2].cnpj, { peso_liquido: 490 }), nota(41, cadastro[2].cnpj, { peso_liquido: 1990 })],
    cadastro,
  );
  assert.deepEqual(numeros(mapa, '1', 1), ['41']);
  assert.deepEqual(numeros(mapa, '1', 2), ['40']);
});

test('instrução reaproveitada meses depois e pedido sem instrução ficam sem nota', () => {
  const p = pedido('1', [entrega(1, 'LOJA BETA', '222')]);
  const antiga = nota(50, cadastro[2].cnpj, { emissao: '2026-09-01T10:00:00-03:00' });
  assert.equal(notasDasEntregas([p], [antiga], cadastro).size, 0);
  assert.equal(notasDasEntregas([{ ...p, instrucao: null }], [nota(51, cadastro[2].cnpj)], cadastro).size, 0);
});

test('nota gravada com o número do pedido na frente da instrução (PÇS) também vale', () => {
  const p = pedido('7400', [entrega(1, 'LOJA BETA', '222')], { instrucao: '900.200' });
  const n = nota(60, cadastro[2].cnpj, { inst_filial: '7400900200' });
  assert.deepEqual(numeros(notasDasEntregas([p], [n], cadastro), '7400', 1), ['60']);
});

test('nota que já está no faturamento de algum pedido não aparece em outro', () => {
  const p = pedido('1', [entrega(1, 'LOJA BETA', '222')]);
  const mapa = notasDasEntregas([p], [nota(70, cadastro[2].cnpj)], cadastro, new Set(['70-1']));
  assert.equal(mapa.size, 0);
});

const porNome = [
  { codigo: '333', nome: 'MERCADO GAMA CAICÓ', cnpj: '33.333.333/0001-33', cidade: 'CAICÓ' },
  { codigo: '444', nome: 'MERCADO DELTA', cnpj: '44.444.444/0001-44', cidade: 'MOSSORÓ' },
];

test('código entre parênteses no fim do nome vale como o código do cliente', () => {
  const p = pedido('1', [entrega(1, 'NOME QUE NÃO ESTÁ NO CADASTRO (222)', 'NATAL')]);
  assert.deepEqual(numeros(notasDasEntregas([p], [nota(80, cadastro[2].cnpj)], cadastro), '1', 1), ['80']);
});

test('apelido entre parênteses acha o cliente pelo nome, se a cidade confere', () => {
  const p = pedido('1', [entrega(1, 'MERCADO DELTA (Alto da Serra)', 'MOSSORO')]);
  assert.deepEqual(numeros(notasDasEntregas([p], [nota(81, porNome[1].cnpj)], porNome), '1', 1), ['81']);
});

test('pelo nome, loja de outra cidade não serve', () => {
  const p = pedido('1', [entrega(1, 'MERCADO GAMA (Caicó)', 'MOSSORÓ')]);
  assert.equal(notasDasEntregas([p], [nota(82, porNome[0].cnpj)], porNome).size, 0);
});

test('CNPJ divergente liga pela razão social curta e pela cidade', () => {
  const cadastroLins = [
    { codigo: '310744', nome: 'LINS COM. DIST. ALIMENTOS', cnpj: '40.796.153/0001-01', cidade: 'MOSSORÓ' },
  ];
  const p = pedido('2659', [entrega(1, 'LINS DIST FRIOS FORNECE FOODS', 'MOSSORÓ')], {
    shipDate: '2026-12-10',
    instrucao: '363.889',
  });
  const nf = nota(235069, '40796153000101', {
    inst_filial: '363889',
    emissao: '2026-12-10T14:22:13-03:00',
    destinatario: 'LINS COMERCIAL DISTRIBUIDORA DE ALIMENTOS LTDA',
    cidade: 'MOSSORO',
  });
  assert.deepEqual(numeros(notasDasEntregas([p], [nf], cadastroLins), '2659', 1), ['235069']);
});

test('nomes abreviados do pedido 2654 ligam pela razão social completa e cidade', () => {
  const casos = [
    ['I L SUPERMERCADOS LIMOEIRO DO NORTE', 'LIMOEIRO DO NORTE', 'IL SUPERMERCADOS LIMOEIRO DO NORTE LTDA'],
    ['I L SUPERMERCADOS ARACATI', 'ARACATI', 'IL SUPERMERCADOS ARACATI LTDA'],
    ['GP COM. ALIMENTOS (Baraúna)', 'BARAUNA', 'GP COMERCIO DE ALIMENTOS LTDA'],
    ['MFM ATACADISTA LTDA', 'AREIA BRANCA', 'MFM ATACADISTA LTDA'],
    ['COM. QUEIROZ & CIA (Santa Delmira)', 'MOSSORO', 'COMERCIAL QUEIROZ E CIA LTDA'],
    ['I L SUPERMERCADOS (Alto São Manoel)', 'MOSSORO', 'IL SUPERMERCADOS LTDA'],
    ['CIA QUEIROZ SUPERMERCADOS (Aeroporto)', 'MOSSORO', 'CIA QUEIROZ SUPERMERCADOS LTDA'],
    ['GFI SUPERMERCADO (Apodi)', 'APODI', 'GFI SUPERMERCADO LTDA'],
    ['QUEIROZ E URBANO (Pau dos Ferros)', 'PAU DOS FERROS', 'QUEIROZ E URBANO LTDA'],
    ['A L URBANO & CIA CAICÓ (Dom Jaime)', 'CAICO', 'A L URBANO E CIA LTDA'],
  ] as const;
  const entregas = casos.map(([name, city], index) => entrega(index + 1, name, city));
  const notas = casos.map(([, city, destinatario], index) =>
    nota(200 + index, `99.999.999/0001-${String(index + 1).padStart(2, '0')}`, {
      inst_filial: '211236',
      destinatario,
      cidade: city,
    }),
  );
  const mapa = notasDasEntregas(
    [pedido('2654', entregas, { shipDate: '2026-12-07', instrucao: '211.236' })],
    notas,
    [],
  );

  casos.forEach((_, index) => {
    assert.deepEqual(numeros(mapa, '2654', index + 1), [String(200 + index)]);
  });
});

test('pedido 2654: vínculo da remessa fixa a NF central à loja correta no faturamento', () => {
  const destino = entrega(3, 'GP COM. ALIMENTOS (Baraúna)', 'BARAUNA');
  const p = pedido('2654', [destino], { instrucao: '211.236' });
  const venda = nota(119373, '18871432000133', {
    inst_filial: '211236',
    natureza: 'Venda de Prod.Estab Venda a Ordem',
    destinatario: 'CENTRAL DE DISTRIBUICAO QUEIROZ LTDA',
    cidade: 'BARAUNA',
    peso_liquido: 1515.4,
  });
  const remessa = nota(119374, '07021738000184', {
    inst_filial: '211236',
    natureza: 'Remessa de Merc.por conta e ordem tercVenda ord.',
    destinatario: 'GP COMERCIAL DE ALIMENTOS EIRELI',
    cidade: 'BARAUNA',
    peso_liquido: 1515.4,
  });
  const cadastroGp = [
    { codigo: '171536', nome: 'GP COM. ALIMENTOS', cnpj: '07.021.738/0001-84', cidade: 'BARAÚNA' },
  ];
  const porEntrega = notasDasEntregas([p], [venda, remessa], cadastroGp).get('2654')!;
  const faturamento = anotarDestinoDasNotasFaturadas(
    [{ number: '119373', series: '1', client: 'CENTRAL DE DISTRIBUICAO QUEIROZ LTDA' }],
    porEntrega,
  );

  assert.equal(faturamento[0].deliverySeq, 3);
  assert.deepEqual(faturamento[0].remessas, [{ number: '119374', series: '1' }]);
});

test('faturamento sem destino único confirmado pela remessa não recebe vínculo forçado', () => {
  const notaDrive = { number: '119373', series: '1', client: 'CD QUEIROZ' };
  const ambiguas = new Map([
    [3, [notaDrive]],
    [6, [notaDrive]],
  ]);
  const [fatura] = anotarDestinoDasNotasFaturadas(
    [{ number: '119373', series: '1', client: 'CD QUEIROZ' }],
    ambiguas,
  );

  assert.equal(fatura.deliverySeq, undefined);
});

test('razão social mais específica desambigua clientes Queiroz na mesma cidade', () => {
  const entregas = [
    entrega(1, 'COM. QUEIROZ & CIA (Santa Delmira)', 'MOSSORO'),
    entrega(2, 'CIA QUEIROZ SUPERMERCADOS (Aeroporto)', 'MOSSORO'),
  ];
  const notaQueirozCia = nota(210, '99.999.999/0001-01', {
    inst_filial: '211236',
    destinatario: 'COMERCIAL QUEIROZ E CIA LTDA',
    cidade: 'MOSSORO',
  });
  const notaSupermercados = nota(211, '99.999.999/0001-02', {
    inst_filial: '211236',
    destinatario: 'CIA QUEIROZ SUPERMERCADOS LTDA',
    cidade: 'MOSSORO',
  });
  const mapa = notasDasEntregas(
    [pedido('2654', entregas, { shipDate: '2026-12-07', instrucao: '211236' })],
    [notaQueirozCia, notaSupermercados],
    [],
  );

  assert.deepEqual(numeros(mapa, '2654', 1), ['210']);
  assert.deepEqual(numeros(mapa, '2654', 2), ['211']);
});

test('pedido 2659 entrega 6: venda a ordem encontra o destinatário remessa pelo CNPJ da filial', () => {
  const cadastroUrbano = [
    { codigo: '142461', nome: 'A L URBANO & CIA', cnpj: '07.110.635/0001-90', cidade: 'MOSSORÓ' },
    { codigo: '2366113', nome: 'A L URBANO & CIA CAICÓ', cnpj: '07.110.635/0002-71', cidade: 'CAICÓ' },
  ];
  const p = pedido('2659', [entrega(1, 'A L URBANO & CIA (Caicó)', 'MOSSORÓ')], {
    shipDate: '2026-12-10',
    instrucao: '363.889',
  });
  const venda = nota(235063, '18871432000133', {
    inst_filial: '363889',
    emissao: '2026-12-10T14:22:15-03:00',
    natureza: 'Venda de Prod.Estab Venda a Ordem',
    destinatario: 'CENTRAL DE DISTRIBUICAO QUEIROZ LTDA',
    cidade: 'MOSSORO',
    peso_liquido: 1013.803,
  });
  const remessa = nota(235064, '07110635000190', {
    inst_filial: '363889',
    emissao: '2026-12-10T14:22:06-03:00',
    natureza: 'Remessa de Merc.por conta e ordem tercVenda ord.',
    destinatario: 'A L URBANO E CIA LTDA',
    cidade: 'MOSSORO',
    peso_liquido: 1013.803,
  });
  assert.deepEqual(numeros(notasDasEntregas([p], [venda, remessa], cadastroUrbano), '2659', 1), ['235063']);
});

test('número seguinte de outra carga não vira par de venda a ordem', () => {
  const p = pedido('1', [entrega(1, 'LOJA BETA', '222')]);
  const venda = nota(90, '99999999000199', { natureza: 'Venda de Prod.Estab Venda a Ordem' });
  const alheia = nota(91, cadastro[2].cnpj, { natureza: 'Remessa de Merc.por conta e ordem tercVenda ord.', inst_filial: '555000' });
  assert.equal(notasDasEntregas([p], [venda, alheia], cadastro).size, 0);
});

test('mesma loja em duas entregas sem peso: não há como dividir, a nota aparece nas duas', () => {
  const p = pedido('1', [entrega(1, 'LOJA BETA', '222'), entrega(2, 'LOJA BETA', '222')]);
  const mapa = notasDasEntregas([p], [nota(95, cadastro[2].cnpj), nota(96, cadastro[2].cnpj, { valor: 101 })], cadastro);
  assert.deepEqual(numeros(mapa, '1', 1), ['95', '96']);
  assert.deepEqual(numeros(mapa, '1', 2), ['95', '96']);
});

test('pesos que não batem com nenhuma linha não empilham as notas numa só entrega', () => {
  const p = pedido('1', [entrega(1, 'LOJA BETA', '222', 1500), entrega(2, 'LOJA BETA', '222', 1285)]);
  const mapa = notasDasEntregas(
    [p],
    [nota(100, cadastro[2].cnpj, { peso_liquido: 2156 }), nota(101, cadastro[2].cnpj, { peso_liquido: 1989 })],
    cadastro,
  );
  assert.deepEqual(numeros(mapa, '1', 1), ['100', '101']);
  assert.deepEqual(numeros(mapa, '1', 2), ['100', '101']);
});

test('duas notas que só cabem na mesma linha: não dá para dividir, as duas aparecem nas duas', () => {
  const p = pedido('1', [entrega(1, 'LOJA BETA', '222', 3500), entrega(2, 'LOJA BETA', '222', 2000)]);
  const mapa = notasDasEntregas(
    [p],
    [nota(102, cadastro[2].cnpj, { peso_liquido: 3500, valor: 1 }), nota(103, cadastro[2].cnpj, { peso_liquido: 3490, valor: 2 })],
    cadastro,
  );
  assert.deepEqual(numeros(mapa, '1', 2), ['102', '103']);
});

test('nota reemitida (mesma instrução, cliente, peso e valor): vale só a mais recente', () => {
  const p = pedido('1', [entrega(1, 'LOJA BETA', '222')]);
  const antiga = nota(104, cadastro[2].cnpj, { emissao: '2026-12-07T10:00:00-03:00' });
  const reemitida = nota(105, cadastro[2].cnpj);
  const outra = nota(106, cadastro[2].cnpj, { peso_liquido: 80, valor: 9 });
  assert.deepEqual(numeros(notasDasEntregas([p], [antiga, reemitida, outra], cadastro), '1', 1), ['105', '106']);
});

test('devolução total não esconde a venda que ela devolve', () => {
  const p = pedido('1', [entrega(1, 'LOJA BETA', '222')]);
  const venda = nota(110, cadastro[2].cnpj, { emissao: '2026-12-07T10:00:00-03:00' });
  const volta = nota(111, cadastro[2].cnpj, { natureza: 'DEVOLUCAO DE VEND.PROD.DO ESTABELECIMENTO' });
  assert.deepEqual(numeros(notasDasEntregas([p], [venda, volta], cadastro), '1', 1), ['110', '111']);
});

test('nota substituída não volta quando a reemitida já está faturada', () => {
  const p = pedido('1', [entrega(1, 'LOJA BETA', '222')]);
  const antiga = nota(112, cadastro[2].cnpj, { emissao: '2026-12-07T10:00:00-03:00' });
  const mapa = notasDasEntregas([p], [antiga, nota(113, cadastro[2].cnpj)], cadastro, new Set(['113-1']));
  assert.deepEqual(numeros(mapa, '1', 1), []);
});

const DEVOLUCAO = 'DEVOLUCAO DE VEND.PROD.DO ESTABELECIMENTO';
const REVENDA = 'VENDA MERC.ADQ.E/OU REC.DE TERC.';

test('devolução com outra Inst. Filial vai para a entrega da venda devolvida (mesmo peso)', () => {
  const p = pedido('1', [entrega(1, 'LOJA BETA', '222')]);
  const venda = nota(30, cadastro[2].cnpj, { peso_liquido: 812.4 });
  const devolucao = nota(31, '99999999000199', { natureza: DEVOLUCAO, inst_filial: '777777', peso_liquido: 812.4 });
  const mapa = notasDasEntregas([p], [venda, devolucao], cadastro);
  assert.deepEqual(numeros(mapa, '1', 1), ['30', '31']);
  assert.equal(mapa.get('1')?.get(1)?.[1].kind, 'devolucao');
});

test('devolução que bate o peso com vendas de pedidos diferentes não é ligada', () => {
  const a = pedido('1', [entrega(1, 'LOJA BETA', '222')]);
  const b = pedido('2', [entrega(1, 'REDE ALFA CENTRO', '111')], { instrucao: '900.200' });
  const vendaA = nota(40, cadastro[2].cnpj, { peso_liquido: 500 });
  const vendaB = nota(41, cadastro[0].cnpj, { peso_liquido: 500, inst_filial: '900200' });
  const devolucao = nota(42, '99999999000199', { natureza: DEVOLUCAO, inst_filial: '777777', peso_liquido: 500 });
  const mapa = notasDasEntregas([a, b], [vendaA, vendaB, devolucao], cadastro);
  assert.deepEqual(numeros(mapa, '1', 1), ['40']);
  assert.deepEqual(numeros(mapa, '2', 1), ['41']);
});

test('devolução de peso sem venda correspondente fica sem pedido', () => {
  const p = pedido('1', [entrega(1, 'LOJA BETA', '222')]);
  const devolucao = nota(50, '99999999000199', { natureza: DEVOLUCAO, inst_filial: '777777', peso_liquido: 123 });
  assert.equal(notasDasEntregas([p], [nota(51, cadastro[2].cnpj), devolucao], cadastro).get('1')?.get(1)?.length, 1);
});

test('nota de mercadoria de terceiros é revenda, e venda a ordem não', () => {
  const p = pedido('1', [entrega(1, 'LOJA BETA', '222')]);
  const mapa = notasDasEntregas([p], [nota(60, cadastro[2].cnpj, { natureza: REVENDA })], cadastro);
  assert.equal(mapa.get('1')?.get(1)?.[0].kind, 'revenda');
});

test('a nota do Drive leva os itens no formato do faturamento', () => {
  const itens = '[{"codigo":"151","quantidade":2535.64}]';
  const convertida = comoNotaDoFaturamento(nota(1, '11111111000101', { itens }));
  assert.deepEqual(convertida.items, [{ code: '151', kg: 2535.64 }]);
});

test('itens ausentes, nulos ou JSON inválido viram lista vazia', () => {
  for (const itens of [undefined, null, '{quebrado', '[{"codigo":"","quantidade":3},{"codigo":"7","quantidade":0}]']) {
    assert.deepEqual(comoNotaDoFaturamento(nota(1, '11111111000101', { itens })).items, []);
  }
});

test('duas notas com o mesmo produto: as duas aparecem no produto', () => {
  const itens = '[{"codigo":"151","quantidade":1400}]';
  const n1 = comoNotaDoFaturamento(nota(530898, '11111111000101', { itens }));
  const n2 = comoNotaDoFaturamento(nota(530899, '11111111000101', { itens }));
  const produto = (code: string) => ({ code, name: 'x', kg: 2800, boxes: null });
  assert.deepEqual(invoicesForProduct([n1, n2], produto('151')).map((n) => n.number), ['530898', '530899']);
  assert.deepEqual(invoicesForProduct([n1, n2], produto('999')), []);
});
