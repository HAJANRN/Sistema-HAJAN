/** E-mail à unidade pedindo os dados do faturamento de um pedido de carne com osso. */
import { normalizarBusca } from '../emissor/formato.ts';
import { invoiceKindOf } from '../types.ts';
import type { BillingInvoice, Order } from '../types.ts';

/** Faturados antes da estreia não ficam marcados como "falta pedir"; o botão continua neles. */
const INICIO_DA_COBRANCA = '2026-12-16';
/** Até este peso a carga cabe num bitruck (mesmo limite da montagem de carga). */
const LIMITE_BITRUCK_KG = 18000;

export function notasDeVenda(pedido: Order): BillingInvoice[] {
  const notas = pedido.billing?.invoices?.length
    ? pedido.billing.invoices
    : pedido.deliveries.flatMap((e) => e.notasDrive ?? []);
  const porNumero = new Map(notas.filter((n) => invoiceKindOf(n) === 'venda').map((n) => [n.number, n]));
  return [...porNumero.values()];
}

export function faltaPedirDados(pedido: Order): boolean {
  if (pedido.type !== 'PCS' || pedido.dadosFaturamentoEm) return false;
  const notas = notasDeVenda(pedido);
  if (!notas.length) return false;
  const faturadoEm = pedido.billing?.billedAt ?? notas.map((n) => n.date ?? '').sort().find(Boolean) ?? '';
  return faturadoEm.slice(0, 10) >= INICIO_DA_COBRANCA;
}

export function veiculoDoPedido(pedido: Order): string {
  const instrucao = `${pedido.billing?.instruction ?? ''} ${pedido.branchInstruction ?? ''}`;
  if (/\bbi-?truck\b/i.test(instrucao)) return 'Bi-truck';
  if (/\bcarreta\b/i.test(instrucao)) return 'Carreta';
  if (!pedido.totalKg) return '';
  return pedido.totalKg > LIMITE_BITRUCK_KG ? 'Carreta' : 'Bi-truck';
}

/** A rota da carne com osso pode ser a sigla ou o nome da unidade digitado. */
export function unidadeDoPedido(
  unidades: Record<string, unknown>[],
  rota: string,
): { sigla: string; emails: string; copia: string } {
  const busca = normalizarBusca(rota);
  const achada = unidades.find((u) => [u.sigla, u.nome].some((t) => normalizarBusca(String(t ?? '')) === busca));
  return {
    sigla: String(achada?.sigla ?? rota),
    emails: String(achada?.emails_faturamento || achada?.emails || ''),
    copia: String(achada?.copia_faturamento ?? ''),
  };
}

const comMilhar = (numero: string) => numero.replace(/\B(?=(\d{3})+$)/g, '.');

export const instrucaoDoPedido = (pedido: Order): string => pedido.billing?.instructionCode || pedido.branchInstruction || '';

function formatarInstrucao(texto: string): string {
  const bruto = texto.trim().replace(/\./g, '');
  return /^\d+$/.test(bruto) ? comMilhar(bruto) : '';
}

const DIAS = ['Dom.', 'Seg.', 'Ter.', 'Qua.', 'Qui.', 'Sex.', 'Sáb.'];

/** "2026-09-26" → "26/09/26 (Sáb.)". Lê a data como calendário, sem fuso. */
function dataComDia(iso: string | null | undefined): string {
  const [ano, mes, dia] = (iso ?? '').slice(0, 10).split('-').map(Number);
  if (!ano || !mes || !dia) return '';
  const semana = DIAS[new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay()];
  const dois = (n: number) => String(n).padStart(2, '0');
  return `${dois(dia)}/${dois(mes)}/${dois(ano % 100)} (${semana})`;
}

const saudacao = (hora: number) => (hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite');

export function montarEmailDadosFaturamento(
  pedido: Order,
  {
    sigla,
    veiculo,
    hora,
    instrucao: digitada,
    nfs,
  }: { sigla: string; veiculo: string; hora: number; instrucao?: string; nfs?: number },
): { assunto: string; corpo: string } {
  const instrucao = formatarInstrucao(digitada ?? instrucaoDoPedido(pedido));
  const identificacao = instrucao
    ? `Inst. ${instrucao} ${sigla} - Pedido Hajan PÇS nº ${pedido.number}`
    : `Pedido Hajan PÇS nº ${pedido.number} ${sigla}`;
  const notas = nfs ?? notasDeVenda(pedido).length;
  const embarque = dataComDia(pedido.shipDate ?? pedido.billing?.shipAt);
  const quantas = notas ? ` c/ ${notas} NF${notas === 1 ? '' : 's'} Venda` : '';
  const carga = `${veiculo ? `${veiculo} ` : ''}Peças${quantas}`;

  const corpo = [
    'Prezados,',
    `${saudacao(hora)} ! Estamos precisando dos Dados do Faturamento (Diário de Faturamento, NFs, Romaneio da Instrução c/ Peso Peça por Peça, Controle de Estadia/Diário de Bordo e Termo de Responsabilidade), vocês conseguem nos ajudar?`,
    identificacao,
    carga,
    ...(embarque ? [`Embarque Previsto: ${embarque}`] : []),
    'Favor verificar, aguardamos retorno.',
  ].join('\n\n');

  return { assunto: `Dados do Faturamento - ${identificacao}`, corpo };
}
