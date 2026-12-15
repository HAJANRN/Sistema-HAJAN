import assert from 'node:assert/strict';
import { test } from 'node:test';
import PDFDocument from 'pdfkit';
import {
  agruparNotas,
  chaveDeCasamento,
  chaveValida,
  decodificarChave,
  ehArquivoDeNota,
  encontrarChave,
  indiceDeNotas,
  lerDanfe,
  lerXmlNota,
} from '../server/parsers/notaFiscal.js';

/** Monta uma chave com dígito verificador calculado aqui, de forma independente do módulo. */
function montarChave({ uf = '24', anoMes = '2611', cnpj = '02916265009209', serie = 1, numero = 12345 } = {}) {
  const base =
    uf + anoMes + cnpj + '55' + String(serie).padStart(3, '0') + String(numero).padStart(9, '0') + '1' + '12345678';
  const pesos = [];
  for (let i = 0; i < 43; i += 1) pesos.push(2 + (i % 8));
  const soma = base
    .split('')
    .reverse()
    .reduce((total, d, i) => total + Number(d) * pesos[i], 0);
  const resto = soma % 11;
  return base + String(resto < 2 ? 0 : 11 - resto);
}

const CHAVE = montarChave();
const agrupada = (chave: string) => chave.match(/.{4}/g)!.join(' ');

const xmlNota = ({
  chave = CHAVE,
  cStat = '100',
  encoding = 'UTF-8',
  duplicatas = [],
}: {
  chave?: string;
  cStat?: string;
  encoding?: string;
  duplicatas?: { numero: string; vencimento: string; valor: string }[];
} = {}) => `<?xml version="1.0" encoding="${encoding}"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">
  <NFe><infNFe Id="NFe${chave}" versao="4.00">
    <ide><cUF>24</cUF><natOp>VENDA DE MERCADORIA</natOp><mod>55</mod><serie>1</serie><nNF>${Number(chave.slice(25, 34))}</nNF>
      <dhEmi>2026-11-20T08:15:00-03:00</dhEmi><tpNF>1</tpNF></ide>
    <emit><CNPJ>02916265009209</CNPJ><xNome>JBS S/A</xNome></emit>
    <dest><CNPJ>11222333000181</CNPJ><xNome>MERCADO SÃO JOSÉ &amp; FILHOS</xNome>
      <enderDest><xMun>Mossoró</xMun><UF>RN</UF></enderDest></dest>
    <det nItem="1"><prod><cProd>101010</cProd><xProd>PATINHO</xProd><uCom>KG</uCom><qCom>120.500</qCom>
      <vUnCom>39.90</vUnCom><vProd>4807.95</vProd></prod></det>
    <det nItem="2"><prod><cProd>202020</cProd><xProd>COXAO MOLE</xProd><uCom>KG</uCom><qCom>80.000</qCom>
      <vUnCom>42.00</vUnCom><vProd>3360.00</vProd></prod></det>
    <total><ICMSTot><vProd>8167.95</vProd><vNF>8167.95</vNF></ICMSTot></total>
    <cobr>${duplicatas.map((d) => `<dup><nDup>${d.numero}</nDup><dVenc>${d.vencimento}</dVenc><vDup>${d.valor}</vDup></dup>`).join('')}</cobr>
    <transp><vol><pesoL>120.500</pesoL><pesoB>125.000</pesoB></vol><vol><pesoL>80.000</pesoL><pesoB>83.000</pesoB></vol></transp>
  </infNFe></NFe>
  <protNFe><infProt><chNFe>${chave}</chNFe><nProt>124260000012345</nProt><cStat>${cStat}</cStat></infProt></protNFe>
</nfeProc>`;

function pdfCom(linhas: string[]): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument();
    const partes: Buffer[] = [];
    doc.on('data', (parte: Buffer) => partes.push(parte));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    for (const linha of linhas) doc.text(linha);
    doc.end();
  });
}

test('chave: valida dígito, UF e modelo', () => {
  assert.equal(chaveValida(CHAVE), true);
  const errada = CHAVE.slice(0, 43) + String((Number(CHAVE[43]) + 1) % 10);
  assert.equal(chaveValida(errada), false);
  assert.equal(chaveValida(CHAVE.slice(1)), false);
  assert.equal(chaveValida('99' + CHAVE.slice(2)), false);
  assert.deepEqual(
    { ...decodificarChave(CHAVE) },
    {
      chave: CHAVE,
      uf: 24,
      anoMes: '2026-11',
      cnpjEmitente: '02916265009209',
      modelo: '55',
      serie: '1',
      numero: '12345',
    },
  );
});

test('chave: acha no meio do texto do DANFE, com espaços e pontos', () => {
  assert.equal(encontrarChave(`CHAVE DE ACESSO\n${agrupada(CHAVE)}\nConsulta`), CHAVE);
  assert.equal(encontrarChave(`chave ${CHAVE.match(/.{4}/g)!.join('.')}`), CHAVE);
  assert.equal(encontrarChave(`NFe${CHAVE}-procNFe.pdf`), CHAVE);
  assert.equal(encontrarChave('CNPJ 02.916.265/0092-09 total 8.167,95'), null);
});

test('chave de casamento: ignora zeros e série vazia', () => {
  assert.equal(chaveDeCasamento('000012345', '001'), '12345-1');
  assert.equal(chaveDeCasamento(12345, null), '12345');
  assert.equal(chaveDeCasamento('12345', ''), '12345');
  assert.equal(chaveDeCasamento('', '1'), null);
});

test('XML: lê dados, itens, pesos e entidades', () => {
  const nota = lerXmlNota(xmlNota());
  assert.equal(nota.ok, true);
  assert.equal(nota.tipo, 'nfe');
  assert.equal(nota.chave, CHAVE);
  assert.equal(nota.numero, '12345');
  assert.equal(nota.serie, '1');
  assert.equal(nota.emitente.nome, 'JBS S/A');
  assert.equal(nota.destinatario.nome, 'MERCADO SÃO JOSÉ & FILHOS');
  assert.equal(nota.destinatario.cidade, 'Mossoró');
  assert.equal(nota.valor, 8167.95);
  assert.equal(nota.pesoLiquido, 200.5);
  assert.equal(nota.pesoBruto, 208);
  assert.equal(nota.itens.length, 2);
  assert.deepEqual(nota.itens[0], {
    codigo: '101010',
    descricao: 'PATINHO',
    quantidade: 120.5,
    unidade: 'KG',
    valorUnitario: 39.9,
    valor: 4807.95,
  });
  assert.equal(nota.autorizada, true);
  assert.equal(nota.entrada, false);
  assert.equal(nota.chaveDeCasamento, '12345-1');
});

test('XML: extrai valor e vencimento de cada duplicata', () => {
  const nota = lerXmlNota(
    xmlNota({
      duplicatas: [
        { numero: '001', vencimento: '2026-12-10', valor: '4083.98' },
        { numero: '002', vencimento: '2027-01-10', valor: '4083.97' },
      ],
    }),
  );
  assert.deepEqual(nota.duplicatas, [
    { numero: '001', vencimento: '2026-12-10', valor: 4083.98 },
    { numero: '002', vencimento: '2027-01-10', valor: 4083.97 },
  ]);
  assert.deepEqual(lerXmlNota(xmlNota()).duplicatas, []);
});

test('XML: arquivo em ISO-8859-1 mantém acentos', () => {
  const bytes = Buffer.from(xmlNota({ encoding: 'ISO-8859-1' }), 'latin1');
  const nota = lerXmlNota(bytes);
  assert.equal(nota.destinatario.cidade, 'Mossoró');
});

test('XML: evento de cancelamento e XML que não é nota', () => {
  const cancelamento = lerXmlNota(`<procEventoNFe><evento><infEvento Id="ID110111${CHAVE}01">
    <chNFe>${CHAVE}</chNFe><dhEvento>2026-11-21T10:00:00-03:00</dhEvento><tpEvento>110111</tpEvento>
    <detEvento><descEvento>Cancelamento</descEvento><xJust>Erro na digitacao do pedido</xJust></detEvento>
  </infEvento></evento></procEventoNFe>`);
  assert.equal(cancelamento.ok, true);
  assert.equal(cancelamento.tipo, 'cancelamento');
  assert.equal(cancelamento.chave, CHAVE);

  assert.equal(lerXmlNota('<config><a>1</a></config>').ok, false);
  const semChave = lerXmlNota(xmlNota({ chave: '1'.repeat(44) }));
  assert.equal(semChave.ok, false);
});

test('DANFE: acha a chave no texto do PDF', async () => {
  const pdf = await pdfCom(['DANFE', 'NF-e Nº 000.012.345 Série 001', 'CHAVE DE ACESSO', agrupada(CHAVE)]);
  const danfe = await lerDanfe(pdf, { nome: 'nota.pdf' });
  assert.equal(danfe.ok, true);
  assert.equal(danfe.chave, CHAVE);
  assert.equal(danfe.numero, '12345');
  assert.equal(danfe.origemChave, 'texto');
});

test('DANFE: sem chave no texto, usa o nome do arquivo; sem nada, explica', async () => {
  const pdf = await pdfCom(['documento sem chave']);
  const pelaNome = await lerDanfe(pdf, { nome: `${CHAVE}.pdf` });
  assert.equal(pelaNome.ok, true);
  assert.equal(pelaNome.origemChave, 'nome');

  const nada = await lerDanfe(pdf, { nome: 'scan.pdf' });
  assert.equal(nada.ok, false);
  assert.match(nada.reason, /chave/);
});

test('agrupar: junta XML + PDF, marca cancelada e lista o que falta', () => {
  const outra = montarChave({ numero: 12346 });
  const terceira = montarChave({ numero: 12347 });
  const { notas, incompletas, comErro } = agruparNotas([
    { caminho: 'a.xml', resultado: lerXmlNota(xmlNota()) },
    { caminho: 'a.pdf', resultado: { ok: true, tipo: 'danfe', chave: CHAVE, origemChave: 'texto' } },
    { caminho: 'b.pdf', resultado: { ok: true, tipo: 'danfe', chave: outra, origemChave: 'nome' } },
    { caminho: 'c.xml', resultado: lerXmlNota(xmlNota({ chave: terceira, cStat: '100' })) },
    { caminho: 'c-cancel.xml', resultado: { ok: true, tipo: 'cancelamento', chave: terceira } },
    { caminho: 'lixo.xml', resultado: { ok: false, reason: 'XML não é de NF-e' } },
  ]);
  assert.equal(notas.length, 3);
  const [a, b, c] = notas;
  assert.equal(a.xml, 'a.xml');
  assert.equal(a.pdf, 'a.pdf');
  assert.equal(a.cancelada, false);
  assert.equal(b.numero, '12346');
  assert.equal(b.dados, null);
  assert.equal(c.cancelada, true);
  assert.deepEqual(incompletas, [
    { chave: outra, numero: '12346', falta: 'xml' },
    { chave: terceira, numero: '12347', falta: 'pdf' },
  ]);
  assert.deepEqual(comErro, [{ caminho: 'lixo.xml', motivo: 'XML não é de NF-e' }]);
});

test('índice: liga a nota do ERP ao arquivo, sem chutar quando o número se repete', () => {
  const serie2 = montarChave({ serie: 2, numero: 500 });
  const serie3 = montarChave({ serie: 3, numero: 500 });
  const { notas } = agruparNotas([
    { caminho: 'a.pdf', resultado: { ok: true, tipo: 'danfe', chave: CHAVE, origemChave: 'texto' } },
    { caminho: 'b.pdf', resultado: { ok: true, tipo: 'danfe', chave: serie2, origemChave: 'texto' } },
    { caminho: 'c.pdf', resultado: { ok: true, tipo: 'danfe', chave: serie3, origemChave: 'texto' } },
  ]);
  const achar = indiceDeNotas(notas);
  assert.equal(achar('000012345', '1')?.chave, CHAVE);
  assert.equal(achar('12345', null)?.chave, CHAVE);
  assert.equal(achar('500', '3')?.chave, serie3);
  assert.equal(achar('500', null), null);
  assert.equal(achar('999', '1'), null);
});

test('arquivos da pasta: só XML e PDF, sem temporários', () => {
  assert.equal(ehArquivoDeNota('NF 123.PDF'), true);
  assert.equal(ehArquivoDeNota('nota.xml'), true);
  assert.equal(ehArquivoDeNota('~$nota.xml'), false);
  assert.equal(ehArquivoDeNota('planilha.xlsx'), false);
});
