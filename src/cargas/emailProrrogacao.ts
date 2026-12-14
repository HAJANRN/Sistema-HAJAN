/** E-mail pedindo prorrogação do boleto quando a entrega atrasa (pedidos de charque). */
import { invoiceKindOf } from '../types.ts';
import type { Order } from '../types.ts';

export interface DadosProrrogacao {
  apelido: string;
  cliente: string;
  codigo: string;
  cnpj: string;
  notas: string[];
  dias: number;
  tipo: string;
  numero: number;
  unidade: string;
  hora?: number;
}

/** Notas de venda do pedido: do faturamento ou, antes dele, das notas do Drive. */
export function notasDoPedido(pedido: Order): string[] {
  const notas = pedido.billing?.invoices?.length
    ? pedido.billing.invoices
    : pedido.deliveries.flatMap((entrega) => entrega.notasDrive ?? []);
  return [...new Set(notas.filter((n) => invoiceKindOf(n) === 'venda').map((n) => n.number))].sort();
}

const saudacao = (hora: number) => (hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite');

export function montarEmailProrrogacao(dados: DadosProrrogacao): { assunto: string; corpo: string } {
  const notas = dados.notas.length ? dados.notas : [''];
  const dias = dados.dias > 0 ? String(dados.dias).padStart(2, '0') : '__';
  const quem = [dados.apelido, dados.codigo].filter(Boolean).join(' – ');
  const pedido = ['Pedido', dados.tipo, dados.numero, dados.unidade.trim()].filter(Boolean).join(' ');
  const assunto = `Prorrogação NF JBS ${dados.notas.join(' / ')} (${quem})`;
  const corpo = [
    'Prezados,',
    '',
    `${saudacao(dados.hora ?? 15)}! Entrega realizada c/ atraso, cliente solicita ${dias} dias, favor dar Ok:`,
    `· ${[dados.cliente, dados.cnpj].filter(Boolean).join(' - ')}`,
    ...notas.map((nota) => `o NF JBS ${nota} - Prorrogação ${dias} dias (${pedido})`),
  ].join('\n');
  return { assunto, corpo };
}
