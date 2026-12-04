import zlib from 'node:zlib';

// ---------------------------------------------------------------------------
// PDF sintético no layout do "Pedido Comercial" (os PDFs reais têm dados de clientes)
// ---------------------------------------------------------------------------

export type Trecho = [number, number, string];

const escapar = (texto: string) => texto.replace(/([()\\])/g, '\\$1');

function conteudo(trechos: Trecho[]): string {
  return trechos
    .map(([x, y, texto]) => `BT /F1 8 Tf 1 0 0 1 ${x} ${y} Tm (${escapar(texto)}) Tj ET`)
    .join('\n');
}

/** PDF mínimo: a 1ª página comprimida (FlateDecode), as outras sem filtro. */
export function montarPdf(paginas: Trecho[][]): Buffer {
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

export interface Dados {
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

export function paginaPedido(d: Dados): Trecho[] {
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

export const NOSSO = '1677169 - HAJAN COMERCIO E REPRESENTACOES';

export const pedidoNosso: Dados = {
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

export const pedidoOutroRep: Dados = {
  numero: '80000002',
  operacao: 9,
  terceiro: '7000001 - DISTRIBUIDOR EXEMPLO',
  escala: '3',
  bruto: '839,930',
  representante: '999 - REP MARIA SOUZA',
};

export const cadastro = {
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

