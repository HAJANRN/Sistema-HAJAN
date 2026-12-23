/**
 * PI (Pedido Comercial) das vendas de grandes contas: um por cliente da venda, no mesmo
 * conteúdo do antigo GerarPedido (cliente, CNPJ, prazo, data, itens, total em R$ e kg).
 */
import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { ROOT } from '../config.js';

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const txt = (v) => String(v ?? '').trim();
const arred = (v) => Math.round(v * 100) / 100;

/** Valor e kg de uma linha conforme o código de unidade da planilha da JBS. */
function calcular(item, qtd, peso) {
  const preco = num(item.preco);
  if (item.unidade_cod === '51') {
    return { quantidade: `${qtd} cx`, kg: peso ? arred(qtd * peso) : null, total: arred(qtd * preco) };
  }
  if (item.unidade_cod === '4') {
    if (!peso) return { quantidade: `${qtd} cx`, kg: null, total: null };
    const kg = arred(qtd * peso);
    return { quantidade: `${qtd} cx`, kg, total: arred(kg * preco) };
  }
  return { quantidade: `${qtd} kg`, kg: qtd, total: arred(qtd * preco) };
}

/**
 * @param venda venda salva (clientes, itens com qtds por cliente)
 * @param base { clientes: Map<código, {nome, cnpj, prazo}>, produtos: Map<código, {peso}> }
 */
export function montarPis(venda, base) {
  const pis = [];
  (venda.clientes ?? []).forEach((c, indice) => {
    const itens = [];
    for (const item of venda.itens ?? []) {
      const qtd = num(item.qtds?.[indice]);
      if (qtd <= 0 || !txt(item.codigo)) continue;
      const peso = num(base.produtos.get(txt(item.codigo))?.peso) || null;
      const { quantidade, kg, total } = calcular(item, qtd, peso);
      itens.push({ codigo: txt(item.codigo), produto: txt(item.nome), quantidade, preco: num(item.preco), kg, total });
    }
    if (!itens.length) return;
    const cad = base.clientes.get(txt(c.terceiro));
    pis.push({
      cliente: {
        codigo: txt(c.terceiro),
        nome: txt(cad?.nome) || txt(c.nome),
        cnpj: txt(cad?.cnpj),
        prazo: txt(cad?.prazo),
        pedidoCliente: txt(c.pedido_cliente),
      },
      itens,
      totalValor: arred(itens.reduce((s, i) => s + (i.total ?? 0), 0)),
      totalKg: arred(itens.reduce((s, i) => s + (i.kg ?? 0), 0)),
      semPeso: itens.some((i) => i.total == null || i.kg == null),
    });
  });
  return pis;
}

/** Cadastro do Emissor (clientes e produtos) para completar o PI. */
export function baseDoEmissor(db) {
  const clientes = new Map();
  const produtos = new Map();
  try {
    for (const r of db.prepare('SELECT codigo, nome_formatado, cnpj, prazo_padrao FROM emissor_clientes').all()) {
      clientes.set(txt(r.codigo), { nome: r.nome_formatado, cnpj: r.cnpj, prazo: r.prazo_padrao });
    }
    for (const r of db.prepare('SELECT codigo, peso FROM emissor_produtos').all()) produtos.set(txt(r.codigo), { peso: r.peso });
  } catch (erro) {
    if (!/no such table/i.test(String(erro?.message))) throw erro;
  }
  return { clientes, produtos };
}

const MM = 72 / 25.4;
const M = 12 * MM;
const LARGURA = 210 * MM - 2 * M;
const COLS = [
  { t: 'Código', w: 18, a: 'left' },
  { t: 'Produto', w: 94, a: 'left' },
  { t: 'Quantidade', w: 24, a: 'right' },
  { t: 'Preço', w: 24, a: 'right' },
  { t: 'Valor total', w: 26, a: 'right' },
];
const brl = (v) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function linha(doc, y, valores, negrito = false) {
  let x = M;
  doc.font(negrito ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor('#000');
  COLS.forEach((c, i) => {
    doc.text(String(valores[i] ?? ''), x + 2, y + 4, { width: c.w * MM - 4, align: c.a, lineBreak: false, ellipsis: true });
    doc.rect(x, y, c.w * MM, 7 * MM).lineWidth(0.4).stroke('#000');
    x += c.w * MM;
  });
  return y + 7 * MM;
}

function desenharPi(doc, pi, hoje) {
  const logo = path.join(ROOT, 'public', 'images', 'hajan-logo.png');
  if (fs.existsSync(logo)) doc.image(logo, M, M, { width: 36 * MM });
  doc.font('Helvetica-Bold').fontSize(16).text('Pedido Comercial', M, M + 2, { width: LARGURA, align: 'center' });
  let y = M + 32 * MM;
  const campo = (rotulo, valor) => {
    doc.font('Helvetica-Bold').fontSize(10).text(`${rotulo}: `, M, y, { width: LARGURA, continued: true }).font('Helvetica').text(valor || '—');
    // endereço comprido quebra em duas linhas: a próxima começa abaixo dele
    y = Math.max(y + 6 * MM, doc.y + 2);
  };
  campo('Código do cliente', pi.cliente.codigo);
  campo('Nome', pi.cliente.nome);
  campo('CNPJ', pi.cliente.cnpj);
  campo('Prazo', pi.cliente.prazo);
  campo('Data do pedido', pi.data || hoje);
  if (pi.cliente.pedidoCliente) campo('Pedido do cliente', pi.cliente.pedidoCliente);
  for (const [rotulo, valor] of pi.extras ?? []) campo(rotulo, valor);
  y += 3 * MM;
  y = linha(doc, y, COLS.map((c) => c.t), true);
  for (const i of pi.itens) {
    if (y > 270 * MM) {
      doc.addPage();
      y = M;
    }
    y = linha(doc, y, [i.codigo, i.produto, i.quantidade, i.precoTexto ?? `R$ ${brl(i.preco)}`, i.total == null ? '—' : `R$ ${brl(i.total)}`]);
  }
  y += 5 * MM;
  doc.font('Helvetica-Bold').fontSize(11);
  doc.text(`Total do pedido: R$ ${brl(pi.totalValor)}`, M, y, { width: LARGURA, align: 'right' });
  doc.text(`Total de kg: ${brl(pi.totalKg)} kg`, M, y + 6 * MM, { width: LARGURA, align: 'right' });
  if (pi.semPeso) {
    doc.font('Helvetica-Oblique').fontSize(8).text('— produto sem peso por caixa no cadastro: valor e kg dessa linha ficam fora do total.', M, y + 14 * MM, { width: LARGURA });
  }
}

/** Um PDF com uma página (ou mais) por cliente. */
export function gerarPisPdf(pis, agora = new Date()) {
  const hoje = agora.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: M, autoFirstPage: false, info: { Title: 'Pedido Comercial' } });
    const partes = [];
    doc.on('data', (p) => partes.push(p));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
    for (const pi of pis) {
      doc.addPage();
      desenharPi(doc, pi, hoje);
    }
    doc.end();
  });
}
