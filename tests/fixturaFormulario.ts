import { strToU8, zipSync } from 'fflate';

const CABECALHO_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';

/** Bytes fixos que fazem as vezes do logo do modelo. */
export const IMAGEM_FALSA = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3, 250, 251, 252, 253]);
export const DESENHO_FALSO = `${CABECALHO_XML}<xdr:wsDr><xdr:sp><xdr:txBody><a:p><a:r><a:t>  X</a:t></a:r></a:p></xdr:txBody></xdr:sp></xdr:wsDr>`;
export const ESTILOS_FALSOS = `${CABECALHO_XML}<styleSheet ${NS}><cellXfs count="3"><xf/><xf/><xf/></cellXfs></styleSheet>`;

const TEXTOS = ['Cliente:', 'NF', 'Valor', 'Data Vencimento', 'Unidade modelo', 'Cliente modelo'];

function textosCompartilhados(): string {
  const itens = TEXTOS.map((texto) => `<si><t>${texto}</t></si>`).join('');
  return `${CABECALHO_XML}<sst ${NS} count="${TEXTOS.length}" uniqueCount="${TEXTOS.length}">${itens}</sst>`;
}

type OpcoesPlanilha = { rotulosInline?: boolean; semCelula?: string };

function rotulo(ref: string, estilo: number, indice: number, inline: boolean): string {
  if (inline) return `<c r="${ref}" s="${estilo}" t="inlineStr"><is><t>${TEXTOS[indice]}</t></is></c>`;
  return `<c r="${ref}" s="${estilo}" t="s"><v>${indice}</v></c>`;
}

function linhaDeParcela(numero: number): string {
  const c = (coluna: string, estilo: number, valor: string) => `<c r="${coluna}${numero}" s="${estilo}"><v>${valor}</v></c>`;
  const celulas = [c('C', 17, '999'), c('D', 20, '12.5'), c('E', 18, '45000'), c('F', 16, '9'), c('G', 15, '45009')].join('');
  return `<row r="${numero}" spans="2:8">${celulas}<c r="H${numero}" s="7"/></row>`;
}

function planilha({ rotulosInline = false, semCelula }: OpcoesPlanilha): string {
  const linha6 = `<row r="6">${rotulo('B6', 2, 4, rotulosInline)}<c r="C6" s="26"><v>1</v></c><c r="D6" s="26"/><c r="G6" s="4" t="s"><v>4</v></c></row>`;
  const linha8 = `<row r="8">${rotulo('B8', 2, 0, rotulosInline)}<c r="C8" s="22" t="s"><v>5</v></c><c r="D8" s="22"/><c r="G8" s="6"><v>7</v></c></row>`;
  const linha14 = `<row r="14">${rotulo('C14', 12, 1, rotulosInline)}${rotulo('D14', 13, 2, rotulosInline)}${rotulo('E14', 13, 3, rotulosInline)}</row>`;
  const linhas = [linha6, linha8, linha14, '<row r="15"><c r="C15" s="14"/></row>', linhaDeParcela(16), linhaDeParcela(17), linhaDeParcela(18)];
  const xml = `${CABECALHO_XML}<worksheet ${NS}><sheetData>${linhas.join('')}</sheetData></worksheet>`;
  if (!semCelula) return xml;
  return xml.replace(new RegExp(`<c r="${semCelula}"[^>]*?(?:/>|>.*?</c>)`), '');
}

/** Monta um .xlsx mínimo com o mesmo layout do modelo real, só com dados inventados. */
export function modeloFalso(opcoes: OpcoesPlanilha = {}): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8(`${CABECALHO_XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`),
    'xl/workbook.xml': strToU8(`${CABECALHO_XML}<workbook ${NS}><sheets><sheet name="01" sheetId="1"/></sheets></workbook>`),
    'xl/styles.xml': strToU8(ESTILOS_FALSOS),
    'xl/sharedStrings.xml': strToU8(textosCompartilhados()),
    'xl/worksheets/sheet1.xml': strToU8(planilha(opcoes)),
    'xl/drawings/drawing1.xml': strToU8(DESENHO_FALSO),
    'xl/media/imagem.png': IMAGEM_FALSA,
  });
}
