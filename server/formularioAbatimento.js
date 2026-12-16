/** Formulário de abatimento em Excel, no desenho aprovado; montado do zero, sem arquivo modelo. */
import { strToU8, zipSync } from 'fflate';

const [VERDE, CLARO, LINHA, TINTA, CINZA, DESTAQUE] = ['FF14342A', 'FFF3F6F4', 'FFD5DDD8', 'FF17241E', 'FF5F6B64', 'FFE1F0E7'];
const fontes = [
  [10, TINTA], [18, 'FFFFFFFF', 1], [10, 'FFCFE3D8'], [11, VERDE, 1], [8.5, CINZA], [11, TINTA, 1], [9, CINZA, 1], [16, VERDE, 1], [11, TINTA],
].map(([sz, cor, b]) => `<font>${b ? '<b/>' : ''}<sz val="${sz}"/><color rgb="${cor}"/><name val="Arial"/></font>`);
const cheio = (c) => `<fill><patternFill patternType="solid"><fgColor rgb="${c}"/></patternFill></fill>`;
const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', cheio(VERDE), cheio(CLARO), cheio(DESTAQUE)];
const lado = (nome, cor, estilo = 'thin') => `<${nome} style="${estilo}"><color rgb="${cor}"/></${nome}>`;
const borders = ['<border/>', `<border>${lado('bottom', LINHA)}</border>`, `<border>${lado('bottom', VERDE, 'medium')}</border>`, `<border>${lado('top', VERDE, 'medium')}</border>`];
const MOEDA = 164, DATA = 14;
const estilos = {};
const xfs = [];
const estilo = (nome, fonte, fill = 0, border = 0, h = 'left', fmt = 0) => {
  estilos[nome] = xfs.length;
  xfs.push(`<xf numFmtId="${fmt}" fontId="${fonte}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${h}" vertical="center" indent="${h === 'center' ? 0 : 1}" wrapText="1"/></xf>`);
};
estilo('base', 0);
estilo('topo', 1, 2); estilo('topoSub', 2, 2); estilo('topoDir', 2, 2, 0, 'right');
estilo('secao', 3, 0, 2);
estilo('rotulo', 4, 3); estilo('valor', 5, 3, 1); estilo('valorData', 5, 3, 1, 'left', DATA); estilo('valorDin', 5, 3, 1, 'left', MOEDA);
estilo('cab', 6, 0, 1); estilo('cabDir', 6, 0, 1, 'right');
estilo('cel', 8, 0, 1); estilo('celData', 8, 0, 1, 'left', DATA); estilo('celDin', 8, 0, 1, 'right', MOEDA);
estilo('soma', 5, 0, 3); estilo('somaDin', 5, 0, 3, 'right', MOEDA);
estilo('contaR', 8, 0, 1); estilo('contaV', 8, 0, 1, 'right', MOEDA);
estilo('novoR', 7, 4); estilo('novoV', 7, 4, 0, 'right', MOEDA);
estilo('nota', 4);

const serial = (iso) => (Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86400000;
const esc = (t) => String(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const dataBr = (iso) => iso.split('-').reverse().join('/');
const cnpjBr = (c) => (/^\d{14}$/.test(c) ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : c);
const MINIMO_DE_LINHAS = 5;
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export function nomeDoFormulario({ titulo, cliente }) {
  const [ano, mes, dia] = titulo.vencimento.split('-');
  const limpo = `Formulario Abatimento NF JBS ${titulo.nf} Vcto ${dia}${MESES[mes - 1]}${ano} ${cliente.nome}`;
  return `${limpo.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180)}.xlsx`;
}

/** Células da folha: guarda por linha e junta as mescladas. */
function folha() {
  const linhas = new Map();
  const mesclas = [];
  const alturas = new Map();
  const por = (ref, valor, nome, ate) => {
    const [, col, n] = ref.match(/([A-Z])(\d+)/);
    const lista = linhas.get(+n) ?? linhas.set(+n, new Map()).get(+n);
    const s = estilos[nome];
    if (valor && typeof valor === 'object') lista.set(col, `<c r="${ref}" s="${s}"><f>${valor.f}</f><v>${valor.v}</v></c>`);
    else if (typeof valor === 'number') lista.set(col, `<c r="${ref}" s="${s}"><v>${valor}</v></c>`);
    else lista.set(col, `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(valor)}</t></is></c>`);
    if (!ate) return;
    for (let c = col.charCodeAt(0) + 1; c <= ate.charCodeAt(0); c++) lista.set(String.fromCharCode(c), `<c r="${String.fromCharCode(c)}${n}" s="${s}"/>`);
    mesclas.push(`${ref}:${ate}${n}`);
  };
  return { linhas, mesclas, alturas, por, alt: (n, pt) => alturas.set(n, pt) };
}

/** Valores em centavos; o Excel recebe em reais. */
export function montarFormulario({ solicitadoEm, cliente, titulo, aps, solicitante }) {
  const { linhas, mesclas, alturas, por, alt } = folha();
  alt(1, 8); alt(2, 34); alt(3, 20);
  por('B2', 'Solicitação de abatimento', 'topo', 'D'); por('E2', `Solicitado em ${dataBr(solicitadoEm)}`, 'topoDir', 'F');
  por('B3', 'HAJAN Comércio e Representações · código 1677169', 'topoSub', 'D'); por('E3', 'Representante Friboi (JBS)', 'topoDir', 'F');

  alt(5, 24); por('B5', 'Cliente', 'secao', 'F');
  alt(6, 19); alt(10, 19);
  por('B6', 'Razão social', 'rotulo', 'D'); por('E6', 'CNPJ', 'rotulo'); por('F6', 'Código JBS', 'rotulo');
  alt(7, 22); por('B7', cliente.nome, 'valor', 'D'); por('E7', cnpjBr(cliente.cnpj), 'valor'); por('F7', cliente.codigo, 'valor');

  alt(9, 24); por('B9', 'Título que recebe o abatimento', 'secao', 'F');
  por('B10', 'Nota fiscal JBS', 'rotulo'); por('C10', 'Vencimento', 'rotulo'); por('D10', 'Título', 'rotulo', 'E'); por('F10', 'Valor atual', 'rotulo');
  alt(11, 22); por('B11', titulo.nf, 'valor'); por('C11', serial(titulo.vencimento), 'valorData'); por('D11', titulo.titulo, 'valor', 'E'); por('F11', titulo.saldo / 100, 'valorDin');

  alt(13, 24); por('B13', 'Créditos (AP) usados', 'secao', 'F');
  alt(14, 20); ['Título da AP', 'Nota de devolução', 'Ocorrência', 'Lançamento'].forEach((t, i) => por(`${'BCDE'[i]}14`, t, 'cab')); por('F14', 'Valor', 'cabDir');
  const fim = 15 + Math.max(aps.length, MINIMO_DE_LINHAS) - 1;
  for (let n = 15, i = 0; n <= fim; n++, i++) {
    const ap = aps[i];
    alt(n, 20);
    por(`B${n}`, ap?.titulo ?? '', 'cel'); por(`C${n}`, ap?.nfd ?? '', 'cel'); por(`D${n}`, ap?.ocorrencia ?? '', 'cel'); por(`E${n}`, ap?.lancamento ? serial(ap.lancamento) : '', 'celData'); por(`F${n}`, ap ? ap.valor / 100 : '', 'celDin');
  }
  const total = aps.reduce((soma, ap) => soma + ap.valor, 0);
  const s = fim + 1;
  alt(s, 22); por(`B${s}`, 'Total dos créditos', 'soma', 'E'); por(`F${s}`, { f: `SUM(F15:F${fim})`, v: total / 100 }, 'somaDin');

  const r = s + 2;
  alt(r, 24); por(`B${r}`, 'Resultado', 'secao', 'F');
  alt(r + 1, 22); por(`B${r + 1}`, 'Valor atual do título', 'contaR', 'E'); por(`F${r + 1}`, { f: 'F11', v: titulo.saldo / 100 }, 'contaV');
  alt(r + 2, 22); por(`B${r + 2}`, 'Abatimento solicitado', 'contaR', 'E'); por(`F${r + 2}`, { f: `-F${s}`, v: -total / 100 }, 'contaV');
  alt(r + 3, 34); por(`B${r + 3}`, 'Novo valor do boleto', 'novoR', 'E'); por(`F${r + 3}`, { f: `F${r + 1}+F${r + 2}`, v: (titulo.saldo - total) / 100 }, 'novoV');

  const o = r + 5;
  alt(o, 24); por(`B${o}`, 'Observações', 'secao', 'F');
  alt(o + 1, 36); por(`B${o + 1}`, 'Créditos de devolução do mesmo grupo de clientes. Favor conceder o abatimento e confirmar quando o boleto for atualizado.', 'contaR', 'F');
  alt(o + 3, 18); por(`B${o + 3}`, `Solicitante: ${solicitante}`, 'nota', 'F');
  const sheetData = [...linhas.keys()].sort((a, b) => a - b).map((n) => {
    const ht = alturas.get(n);
    return `<row r="${n}"${ht ? ` ht="${ht}" customHeight="1"` : ''}>${[...linhas.get(n)].sort(([a], [b]) => a.localeCompare(b)).map(([, x]) => x).join('')}</row>`;
  });
  for (const [n, ht] of alturas) if (!linhas.has(n)) sheetData.unshift(`<row r="${n}" ht="${ht}" customHeight="1"/>`);
  const larguras = [2, 19, 20, 17, 21, 19];
  const NS = 'http://schemas.openxmlformats.org';
  const x = (t) => strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${t}`);
  const zip = zipSync({
    '[Content_Types].xml': x(`<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`),
    '_rels/.rels': x(`<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': x(`<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets><sheet name="Abatimento" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">Abatimento!$A$1:$F$${o + 3}</definedName></definedNames></workbook>`),
    'xl/_rels/workbook.xml.rels': x(`<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    'xl/styles.xml': x(`<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="${MOEDA}" formatCode="&quot;R$&quot; #,##0.00;&quot;− R$&quot; #,##0.00"/></numFmts><fonts count="${fontes.length}">${fontes.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`),
    'xl/worksheets/sheet1.xml': x(`<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetFormatPr defaultRowHeight="14"/><cols>${larguras.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${sheetData.join('')}</sheetData><mergeCells count="${mesclas.length}">${mesclas.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells><printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0" footer="0"/><pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="1"/></worksheet>`),
  });
  return zip;
}
