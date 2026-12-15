/** E-mail pedindo prorrogação do boleto quando a entrega atrasa (pedidos de charque, SPG e caixaria). */
import { invoiceKindOf, isEscDelivery } from '../types.ts';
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

/** Notas de venda do pedido, sem as de parada ESC: do faturamento ou, antes dele, das notas do Drive. */
export function notasDoPedido(pedido: Order): string[] {
  const notas = pedido.billing?.invoices?.length
    ? pedido.billing.invoices.filter((n) => !isEscDelivery(pedido, n.client))
    : pedido.deliveries.filter((e) => !isEscDelivery(pedido, e.name)).flatMap((e) => e.notasDrive ?? []);
  return [...new Set(notas.filter((n) => invoiceKindOf(n) === 'venda').map((n) => n.number))].sort();
}

/** Casamentos número-série para buscar no Drive apenas as notas selecionadas do cliente. */
export function casamentosDasNotas(pedido: Order, numeros: string[], codigoCliente = '', nomeCliente = ''): string[] {
  const selecionadas = new Set(numeros.map((numero) => String(Number(numero))));
  const notas = pedido.billing?.invoices?.length
    ? pedido.billing.invoices
    : pedido.deliveries.filter((entrega) => !isEscDelivery(pedido, entrega.name)).flatMap((entrega) => entrega.notasDrive ?? []);
  const nomeNormalizado = nomeCliente.trim().toLocaleUpperCase('pt-BR');
  return [
    ...new Set(
      notas
        .filter((nota) => !isEscDelivery(pedido, nota.client) && invoiceKindOf(nota) === 'venda')
        .filter((nota) => selecionadas.has(String(Number(nota.number))))
        .filter((nota) => {
          if (codigoCliente && nota.clientCode) return nota.clientCode === codigoCliente;
          if (!nomeNormalizado) return true;
          return [nota.client, nota.clientOfficial].some(
            (nome) => nome?.trim().toLocaleUpperCase('pt-BR') === nomeNormalizado,
          );
        })
        .map((nota) => {
          const numero = Number(String(nota.number ?? '').replace(/\D/g, ''));
          if (!numero) return null;
          const serie = nota.series == null || String(nota.series).trim() === '' ? null : Number(String(nota.series).replace(/\D/g, ''));
          return serie == null || Number.isNaN(serie) ? `${numero}` : `${numero}-${serie}`;
        })
        .filter((casamento): casamento is string => casamento != null),
    ),
  ];
}

export interface Loja {
  id: number;
  codigo: string;
  nome: string;
  cnpj: string;
}

/**
 * Loja que já vem escolhida: a do código da nota; sem código, a lembrada ou a única.
 * Na dúvida, nenhuma: CNPJ errado no e-mail é pior que escolher à mão.
 */
export function escolherLoja(lojas: Loja[], codigoDaNota: string, lembrada: string | null): Loja | undefined {
  if (codigoDaNota) return lojas.find((l) => l.codigo === codigoDaNota);
  return lojas.find((l) => String(l.id) === lembrada) ?? (lojas.length === 1 ? lojas[0] : undefined);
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
