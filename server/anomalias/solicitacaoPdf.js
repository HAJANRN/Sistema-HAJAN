/**
 * PDF de controle anexado ao e-mail que pede as instruções fechadas: um quadro por instrução e
 * par de datas, no mesmo formato do Emissor Local.
 */
import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { ROOT } from '../config.js';
import { dataBr } from '../emissor/emissorRegras.js';

const MM = 72 / 25.4;
const MARGEM = 10 * MM;
const FIM = 595.28 - 12 * MM;
const FOLGA = 2;

const numero = (v) => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const COLUNAS = [
  ['Entrega', 13, 'center', (l, i) => String(i + 1).padStart(2, '0')],
  ['Escala', 13, 'center', (l) => l.escala || '-'],
  ['Pedido JBS', 20, 'center', (l) => l.pedidoJbs],
  ['Op.', 9, 'center', (l) => String(l.operacao)],
  ['Cliente', 52, 'left', (l) => l.cliente],
  ['Destino', 30, 'left', (l) => l.destino || '-'],
  ['Itens', 75, 'left', (l) => l.itens || '-'],
  ['Peso (kg)', 20, 'right', (l) => numero(l.peso)],
  ['Valor', 26, 'right', (l) => `R$ ${numero(l.valor)}`],
  ['Situação', 19, 'center', (l) => l.situacao || '-'],
];
const INDICE_ITENS = 6;

const alturaDaLinha = (doc, celulas) =>
  Math.max(...celulas.map((c, i) => doc.heightOfString(c || ' ', { width: COLUNAS[i][1] * MM - 2 * FOLGA }))) + 2 * FOLGA + 2;

function desenharLinha(doc, celulas, { cabecalho = false } = {}) {
  doc.font(cabecalho ? 'Helvetica-Bold' : 'Helvetica').fontSize(7);
  const altura = alturaDaLinha(doc, celulas);
  const y = doc.y;
  let x = MARGEM;
  celulas.forEach((celula, i) => {
    const largura = COLUNAS[i][1] * MM;
    if (cabecalho) doc.rect(x, y, largura, altura).fill('#f1f4f7');
    doc.rect(x, y, largura, altura).lineWidth(0.5).stroke('#000000');
    doc.fillColor('#000000').text(celula, x + FOLGA, y + FOLGA + 1, {
      width: largura - 2 * FOLGA,
      align: cabecalho ? 'center' : COLUNAS[i][2],
    });
    x += largura;
  });
  doc.y = y + altura;
}

/** Uma entrega com itens demais para uma página continua em outras linhas, só com os itens. */
function partesDaLinha(doc, celulas, maximo) {
  doc.font('Helvetica').fontSize(7);
  if (alturaDaLinha(doc, celulas) <= maximo) return [celulas];
  const partes = [];
  let atual = [];
  for (const item of celulas[INDICE_ITENS].split(', ')) {
    const tentativa = celulas.map((c, i) => (i === INDICE_ITENS ? [...atual, item].join(', ') : c));
    if (atual.length && alturaDaLinha(doc, tentativa) > maximo) {
      partes.push(atual.join(', '));
      atual = [];
    }
    atual.push(item);
  }
  partes.push(atual.join(', '));
  return partes.map((itens, n) => celulas.map((c, i) => (i === INDICE_ITENS ? itens : n ? '' : c)));
}

function novaPagina(doc) {
  doc.addPage();
  doc.y = MARGEM;
}

function desenharGrupo(doc, grupo) {
  const titulo =
    `Inst. Filial ${grupo.instFilial || '-'}` +
    (grupo.instrucao ? ` - Instrução ${grupo.instrucao}` : '') +
    ` - ${grupo.unidade || '?'} - Embarque ${grupo.embarque || '?'} -> Entrega ${grupo.entrega || '?'}`;
  const nomes = COLUNAS.map(([nome]) => nome);
  const abrir = () => {
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#000000').text(titulo, MARGEM, doc.y);
    doc.y += 2;
    desenharLinha(doc, nomes, { cabecalho: true });
  };
  // espaço para título, cabeçalho e ao menos o começo da primeira entrega
  if (doc.y + 30 * MM > FIM) novaPagina(doc);
  else doc.y += 3 * MM;
  abrir();
  grupo.linhas.forEach((linha, indice) => {
    const celulas = COLUNAS.map(([, , , valor]) => String(valor(linha, indice)));
    for (const parte of partesDaLinha(doc, celulas, FIM - MARGEM - 20 * MM)) {
      doc.font('Helvetica').fontSize(7);
      if (doc.y + alturaDaLinha(doc, parte) > FIM) {
        novaPagina(doc);
        abrir();
      }
      desenharLinha(doc, parte);
    }
  });
}

export function gerarSolicitacaoPdf({ data, grupos }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margins: { top: MARGEM, left: MARGEM, right: MARGEM, bottom: 0 },
      info: { Title: 'Solicitação de instruções fechadas' },
    });
    const partes = [];
    doc.on('data', (parte) => partes.push(parte));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);

    const logo = path.join(ROOT, 'public', 'images', 'hajan-logo.png');
    const temLogo = fs.existsSync(logo);
    if (temLogo) doc.image(logo, MARGEM, 4 * MM, { width: 34 * MM });
    doc.y = temLogo ? 26 * MM : MARGEM;
    doc
      .font('Helvetica-Bold')
      .fontSize(11)
      .fillColor('#000000')
      .text('Solicitação de instruções fechadas - HAJAN (FRIBOI)', MARGEM, doc.y, { align: 'center' });
    doc.font('Helvetica').fontSize(8).text(`Vendedor: 1677169-HAJAN COM. E REPRESENTAÇÕES | ${dataBr(data)}`, MARGEM);
    for (const grupo of grupos) desenharGrupo(doc, grupo);
    doc.end();
  });
}
