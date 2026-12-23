/** Romaneio da JBS (peso peça por peça): qual página é de qual cliente e o recorte de cada entrega. */
import PDFDocument from 'pdfkit';
import { PDFParse } from 'pdf-parse';
import { remetenteAutenticado } from '../anomalias/emailsAnomalia.js';
import { mesmoCliente } from '../cadastros/mesmoCliente.js';

export const TAMANHO_MAXIMO = 20 * 1024 * 1024;
const ASSUNTO = /Pedido\s+Hajan\s+P[ÇC]S\s+n\s*[º°o.]*\s*(\d{3,6})/i;

export async function lerPaginas(buffer) {
  const leitor = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    return (await leitor.getText()).pages.map((pagina) => pagina.text);
  } finally {
    await leitor.destroy();
  }
}

/**
 * Cada cliente começa numa página com o título "Romaneio"; a primeira coluna é o cliente da entrega.
 * Página sem título continua a anterior.
 */
export function agruparPaginas(textos) {
  const grupos = [];
  textos.forEach((texto, i) => {
    if (/^\s*Romaneio\b/.test(texto)) {
      const depois = texto.split(/Terceiro Entrega[^\n]*\n/)[1] ?? '';
      const bloco = depois.split(/Transportadora/)[0];
      grupos.push({ codigo: /^\s*(\d+)/.exec(bloco)?.[1] ?? '', texto: bloco.replace(/\s+/g, ' ').trim(), paginas: [i + 1] });
    } else {
      grupos.at(-1)?.paginas.push(i + 1);
    }
  });
  return grupos;
}

const semAcento = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

/** Páginas da entrega: pelo código do cliente; sem ele, pelo nome na mesma cidade (só se apontar um cliente). */
export function paginasDaEntrega(clientes, { codigo, nome, cidade }) {
  let dele = codigo ? clientes.filter((c) => c.codigo === String(codigo)) : [];
  if (!dele.length && cidade) {
    const parecidos = clientes.filter(
      (c) => semAcento(c.texto).includes(semAcento(cidade)) && mesmoCliente(c.texto.replace(/^\d+\s*/, ''), nome),
    );
    if (new Set(parecidos.map((c) => c.codigo)).size === 1) dele = parecidos;
  }
  return dele.flatMap((c) => c.paginas);
}

/** Um romaneio por pedido: o do e-mail mais novo, de remetente da Friboi que o Gmail confirmou. */
export function escolherRomaneios(mensagens) {
  const porPedido = new Map();
  for (const m of mensagens) {
    const numero = Number(ASSUNTO.exec(m.assunto ?? '')?.[1]);
    const de = String(m.de ?? '').toLowerCase();
    if (!numero || !/@friboi\.com\.br>?\s*$/.test(de) || !remetenteAutenticado(m)) continue;
    const anexo = (m.anexos ?? []).find((a) => /^ROMANEIO.*\.PDF$/.test(semAcento(a.nome).trim()) && a.tamanho <= TAMANHO_MAXIMO);
    if (!anexo || porPedido.get(numero)?.dataEmail >= m.recebidaEm) continue;
    porPedido.set(numero, { numero, uid: m.uid, parte: anexo.parte, nome: anexo.nome, dataEmail: m.recebidaEm });
  }
  return [...porPedido.values()];
}

/** Novo PDF só com as páginas pedidas (cada uma vira imagem, nítida o bastante para imprimir). */
export async function recortar(buffer, paginas) {
  const leitor = new PDFParse({ data: new Uint8Array(buffer) });
  let imagens;
  try {
    imagens = (await leitor.getScreenshot({ partial: paginas, scale: 2, imageBuffer: true, imageDataUrl: false })).pages;
  } finally {
    await leitor.destroy();
  }
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ autoFirstPage: false });
    const pedacos = [];
    doc.on('data', (p) => pedacos.push(p));
    doc.on('end', () => resolve(Buffer.concat(pedacos)));
    doc.on('error', reject);
    for (const imagem of imagens) {
      const tamanho = [imagem.width / 2, imagem.height / 2];
      doc.addPage({ size: tamanho, margin: 0 }).image(Buffer.from(imagem.data), 0, 0, { width: tamanho[0], height: tamanho[1] });
    }
    doc.end();
  });
}
