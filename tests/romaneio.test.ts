import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import PDFDocument from 'pdfkit';
import { agruparPaginas, escolherRomaneios, lerPaginas, paginasDaEntrega, recortar } from '../server/cargas/romaneio.js';
import { criarBuscadorDeRomaneios, listarRomaneios, lerRomaneio } from '../server/cargas/romaneiosGmail.js';
import { entregasComRomaneio, paginasDoPedido } from '../server/cargas/romaneiosRoutes.js';

const cabecalho = (codigo: string, nome: string, cidade: string) =>
  `Romaneio\nInstrução: 1\nTerceiro Entrega \tCidade \tTerceiro Cobrança \tCidade\n${codigo} \t${nome} \t999 \tCD\n${cidade}/RN\n`;

function pdfDe(paginas: string[]): Promise<Buffer> {
  return new Promise((ok) => {
    const doc = new PDFDocument({ autoFirstPage: false });
    const pedacos: Buffer[] = [];
    doc.on('data', (p) => pedacos.push(p));
    doc.on('end', () => ok(Buffer.concat(pedacos)));
    for (const texto of paginas) doc.addPage().fontSize(10).text(texto);
    doc.end();
  });
}

test('página sem o título continua a do cliente anterior', () => {
  const grupos = agruparPaginas([cabecalho('111', 'MERCADO UM', 'NATAL'), 'Resumo por Pedido', cabecalho('222', 'MERCADO DOIS', 'MOSSORÓ')]);
  assert.deepEqual(grupos.map((g) => [g.codigo, g.paginas]), [['111', [1, 2]], ['222', [3]]]);
});

test('a entrega acha as suas páginas pelo código e, sem ele, pelo nome na mesma cidade', () => {
  const clientes = [
    { codigo: '111', texto: 'MERCADO UM LTDA NATAL/RN', paginas: [1, 2] },
    { codigo: '222', texto: 'A L URBANO E CIA LTDA MOSSORÓ/RN', paginas: [3] },
    { codigo: '111', texto: 'MERCADO UM LTDA NATAL/RN', paginas: [4] },
  ];
  assert.deepEqual(paginasDaEntrega(clientes, { codigo: '111', nome: 'OUTRO NOME', cidade: 'X' }), [1, 2, 4]);
  assert.deepEqual(paginasDaEntrega(clientes, { codigo: null, nome: 'A L URBANO & CIA', cidade: 'MOSSORÓ' }), [3]);
  assert.deepEqual(paginasDaEntrega(clientes, { codigo: null, nome: 'A L URBANO & CIA', cidade: 'CAICÓ' }), []);
});

const AUTENTICADO = (dominio: string) => `Authentication-Results: mx.google.com; dmarc=pass header.from=${dominio}\r\n`;
const mensagem = (extra: object = {}) => ({
  uid: 1,
  de: 'x@friboi.com.br',
  autenticacao: AUTENTICADO('friboi.com.br'),
  assunto: 'RES: Dados do Faturamento - Inst. 364.430 RED - Pedido Hajan PÇS nº 2664',
  recebidaEm: new Date('2026-12-18T22:00:00Z'),
  anexos: [{ parte: '2', nome: 'romaneio.pdf', tamanho: 10 }],
  ...extra,
});

test('só vale romaneio da Friboi com o número do pedido no assunto; o mais novo ganha', () => {
  const achados = escolherRomaneios([
    mensagem(),
    mensagem({ uid: 2, recebidaEm: new Date('2026-12-19T00:00:00Z') }),
    mensagem({ uid: 3, de: 'a@outro.com', autenticacao: AUTENTICADO('outro.com'), recebidaEm: new Date('2026-12-20T00:00:00Z') }),
    mensagem({ uid: 4, assunto: 'sem número' }),
    mensagem({ uid: 5, assunto: 'Pedido Hajan PÇS nº 2665', anexos: [{ parte: '2', nome: 'diario.pdf', tamanho: 10 }] }),
  ]);
  assert.deepEqual(achados.map((a) => [a.numero, a.uid]), [[2664, 2]]);
});

test('busca no e-mail, guarda e entrega só as páginas do cliente, sem baixar de novo', async () => {
  const pdf = await pdfDe([cabecalho('111', 'MERCADO UM', 'NATAL'), 'Resumo por Pedido', cabecalho('222', 'MERCADO DOIS', 'MOSSORÓ')]);
  const db = new DatabaseSync(':memory:');
  let baixados = 0;
  const buscador = criarBuscadorDeRomaneios({
    db,
    abrirCaixa: async () => ({
      anexosDesde: async () => [mensagem()],
      baixarAnexo: async () => ((baixados += 1), pdf),
      fechar: async () => {},
    }),
  });
  await buscador.rodarUmaVez();
  await buscador.rodarUmaVez();
  assert.equal(baixados, 1);
  assert.deepEqual(listarRomaneios(db).map((r) => [r.numero, r.clientes.map((c) => c.paginas)]), [[2664, [[1, 2], [3]]]]);
  const recorte = await recortar(lerRomaneio(db, 2664).arquivo, [3]);
  assert.equal(recorte.subarray(0, 4).toString(), '%PDF');
  assert.equal((await lerPaginas(recorte)).length, 1);
});

test('diz em quais entregas há romaneio, achando o código do cliente pelo cadastro', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE orders (id TEXT, type TEXT, number INTEGER, updated_at TEXT);
    CREATE TABLE deliveries (order_id TEXT, seq INTEGER, name TEXT, city TEXT);
    CREATE TABLE emissor_clientes (codigo TEXT, nome_formatado TEXT);
    INSERT INTO orders VALUES ('p','PCS',2664,'2026-12-18');
    INSERT INTO deliveries VALUES ('p',1,'MERCADO UM','NATAL'), ('p',2,'SEM NOTA','NATAL');
    INSERT INTO emissor_clientes VALUES ('111','MERCADO UM (111)');`);
  listarRomaneios(db);
  db.prepare('INSERT INTO romaneios VALUES (?,?,?,?,?)').run(2664, 'romaneio.pdf', '2026-12-18', JSON.stringify([{ codigo: '111', texto: '', paginas: [3] }]), Buffer.from('%PDF'));
  assert.deepEqual(entregasComRomaneio(db), { 2664: [1] });
  assert.deepEqual(paginasDoPedido(db, 2664, 1), [3]);
  assert.deepEqual(paginasDoPedido(db, 2664, 2), []);
});
