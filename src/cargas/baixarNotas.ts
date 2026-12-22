import { zipSync } from 'fflate';
import type { Order } from '../types.ts';

export interface NotaDoPedido {
  number: string;
  series: string | null;
}

/** Mesmo casamento do servidor: número sem zeros à esquerda + série ("107096-1"). */
const casamento = ({ number, series }: NotaDoPedido) => {
  const n = Number(String(number).replace(/\D/g, ''));
  const s = String(series ?? '').replace(/\D/g, '');
  return s ? `${n}-${Number(s)}` : `${n}`;
};

/** Todas as notas do pedido: faturamento, remessas e as lidas do Drive, sem repetir. */
export function notasDoPedido(order: Pick<Order, 'billing' | 'deliveries'>): NotaDoPedido[] {
  const notas = [
    ...(order.billing?.invoices ?? []),
    ...order.deliveries.flatMap((e) => e.notasDrive ?? []),
  ].flatMap((nota) => [nota, ...(nota.remessas ?? [])]);
  return [...new Map(notas.map((n) => [casamento(n), { number: n.number, series: n.series }])).values()];
}

/** Baixa os DANFEs e junta num .zip; `faltando` são os números sem PDF ou que falharam. */
export async function zipDasNotas(
  notas: NotaDoPedido[],
  pdfs: Record<string, string>,
  baixar: (url: string) => Promise<Uint8Array | null>,
  andou: (feitas: number) => void = () => {},
) {
  const arquivos: Record<string, Uint8Array> = {};
  const faltando: string[] = [];
  // uma por vez: o servidor busca cada PDF no Drive
  for (const nota of notas) {
    const id = casamento(nota);
    const chave = pdfs[id] ?? pdfs[id.split('-')[0]];
    const bytes = chave ? await baixar(`/api/notas/${chave}/pdf`).catch(() => null) : null;
    if (bytes) arquivos[`DANFE ${id}.pdf`] = bytes;
    else faltando.push(nota.number);
    andou(Object.keys(arquivos).length + faltando.length);
  }
  // PDF já é comprimido: só empacota
  const zip = Object.keys(arquivos).length ? zipSync(arquivos, { level: 0 }) : null;
  return { zip, faltando };
}
