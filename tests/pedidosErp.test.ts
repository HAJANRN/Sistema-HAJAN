import assert from 'node:assert/strict';
import { test } from 'node:test';

const { lerPaginasPedidos, lerPdfPedidos } = await import('../server/parsers/pedidosErp.js' as string);

interface Opcoes {
  numero?: string;
  cidade?: string;
  filial?: string;
  cargas?: string[];
  itens?: string[];
  liquido?: string | null;
}

const ITENS = [
  '01 815 MAMINHA DA ALCATRA BOVINO CONGELADO \t10.000,000 KG \t45,00000 \t3458 \t120',
  '02 383912 PEITO E COSTELA DO DIANTEIRO (COM OSSO)750,000 KG \t24,75000 \t3458 \t120',
];

function pagina({
  numero = '11111111',
  cidade = 'NATAL \tRN',
  filial = '28 - MTZ',
  cargas = ['01 14/12/2026 10/12/2026 Não'],
  itens = ITENS,
  liquido = '10.750,000',
}: Opcoes = {}) {
  return [
    `Pedido Comercial - Nº ${numero} - MTZ`,
    'Operação Comercial: 1857 - S-Carnes-Terceiro-Venda',
    'Complemento:\tRUA TESTE 1',
    cidade,
    '123-CLIENTE TESTE LTDA',
    'Cliente (Razão Social): CLIENTE TESTE LTDA',
    ...cargas,
    ...itens,
    ...(liquido ? [`PESOS ESTIMADOS - Líquido: ${liquido}`] : []),
    'Motivo Cancelamento \tDt Cancel.\tInst. Filial Ped. Filial Emp. Filial',
    filial,
    '09/12/2026 08:38:47',
    '1\tModelo de Formulário Genérico - Pedido Comercial - Pag.',
  ].join('\n');
}

const um = (opcoes?: Opcoes) => lerPaginasPedidos([pagina(opcoes)]).pedidos[0];

test('lê um pedido em MTZ', () => {
  const { impressoEm, pedidos } = lerPaginasPedidos([pagina()]);
  assert.equal(impressoEm, '2026-12-09T08:38:47');
  assert.deepEqual(pedidos, [
    {
      numero: '11111111',
      cliente: 'CLIENTE TESTE LTDA',
      cidade: 'NATAL',
      embarque: '2026-12-10',
      entrega: '2026-12-14',
      filial: 'MTZ',
      situacao: 'mtz',
      itens: [
        { codigo: '815', descricao: 'MAMINHA DA ALCATRA BOVINO CONGELADO', kg: 10000 },
        { codigo: '383912', descricao: 'PEITO E COSTELA DO DIANTEIRO (COM OSSO)', kg: 750 },
      ],
      kg: 10750,
      conferir: null,
    },
  ]);
});

test('cidade e UF em linhas separadas', () => {
  assert.equal(um({ cidade: 'PATOS\nGALPAO01\nPB' }).cidade, 'PATOS');
});

test('filial alocada e sem filial', () => {
  const alocado = um({ filial: '736205\n563941\n180 - MZL' });
  assert.equal(alocado.situacao, 'alocado');
  assert.equal(alocado.filial, 'MZL');
  const sem = lerPaginasPedidos([pagina(), pagina({ numero: '22222222', filial: '-' })]).pedidos[1];
  assert.equal(sem.situacao, 'sem-filial');
  assert.equal(sem.filial, '');
});

test('pedido em duas páginas junta os itens', () => {
  const primeira = pagina({ itens: [ITENS[0]], liquido: null });
  const segunda = pagina({ cargas: [], itens: [ITENS[1]] });
  const { pedidos } = lerPaginasPedidos([primeira, segunda]);
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].itens.length, 2);
  assert.equal(pedidos[0].conferir, null);
});

test('duas linhas de carga vão para conferir', () => {
  const p = um({ cargas: ['01 14/12/2026 10/12/2026 Não', '02 18/12/2026 15/12/2026 Não'] });
  assert.match(p.conferir, /carga/);
});

test('soma diferente do peso líquido vai para conferir', () => {
  assert.match(um({ liquido: '12.000,000' }).conferir, /peso/);
});

test('texto que não é pedido é recusado', () => {
  assert.throws(() => lerPaginasPedidos(['texto qualquer']), { status: 400 });
});

test('arquivo que não é PDF é recusado', async () => {
  await assert.rejects(lerPdfPedidos(Buffer.from('não sou um pdf')), { status: 400 });
  await assert.rejects(lerPdfPedidos(Buffer.alloc(0)), { status: 400 });
});

test('código curto vem separado por tabulação', () => {
  const p = um({ itens: ['01 \t40 COXAO MOLE BOVINO RESFRIADO \t10.750,000 KG \t36,00000 \t3458'] });
  assert.deepEqual(p.itens, [{ codigo: '40', descricao: 'COXAO MOLE BOVINO RESFRIADO', kg: 10750 }]);
});

test('texto feito para travar o leitor é lido rápido', () => {
  const armadilhas = [
    `Complemento:\n${' '.repeat(60_000)}x`,
    `01 815 ${' '.repeat(60_000)}x`,
    `01 815 A${'\n'.repeat(60_000)}x`,
  ];
  const inicio = Date.now();
  for (const armadilha of armadilhas) um({ cidade: armadilha, itens: [...ITENS, armadilha] });
  assert.ok(Date.now() - inicio < 1000, `levou ${Date.now() - inicio} ms`);
});

test('PDF com páginas demais é recusado', () => {
  assert.throws(() => lerPaginasPedidos(Array(2001).fill(pagina())), { status: 400 });
});

test('data de impressão no futuro é recusada, para não bloquear os próximos PDFs', () => {
  assert.throws(() => lerPaginasPedidos([pagina()], new Date('2026-12-01T12:00:00Z')), { status: 400 });
  assert.equal(lerPaginasPedidos([pagina()], new Date('2026-12-08T12:00:00Z')).pedidos.length, 1);
});

test('PDF com texto grande demais é recusado', () => {
  assert.throws(() => lerPaginasPedidos([pagina(), 'x'.repeat(3_000_001)]), { status: 400 });
});

test('cabeçalho solto, sem item e sem filial, não substitui a lista de pedidos', () => {
  assert.throws(() => lerPaginasPedidos(['Pedido Comercial - Nº 123\n09/12/2026 08:38:47']), { status: 400 });
  assert.throws(() => lerPaginasPedidos([pagina({ filial: '-' })]), { status: 400 });
});
