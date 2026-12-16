import type { Grupo, Titulo } from './tipos.ts';

export const dinheiro = (centavos: number): string =>
  `R$ ${(centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const dataBr = (iso: string): string => iso.slice(0, 10).split('-').reverse().join('/');

/** "0100000000-003" → 3 */
export const parcelaDe = (titulo: string): number => Number(titulo.split('-')[1]) || 1;

/**
 * Todas as APs assinadas e livres do grupo, e o boleto que as comporta: de preferência o da mesma nota
 * (3ª parcela, depois as outras da maior para a menor); senão, o que vence primeiro.
 */
export function sugerir(grupo: Grupo): { aps: string[]; titulo: string | null; motivo: string } {
  const usaveis = grupo.aps.filter((a) => a.livre && a.assinada);
  const aps = usaveis.map((a) => a.titulo);
  if (!aps.length) return { aps, titulo: null, motivo: 'Nenhuma AP assinada e livre neste grupo.' };
  const total = usaveis.reduce((soma, a) => soma + a.saldo, 0);
  const notas = new Set(usaveis.map((a) => a.nf).filter(Boolean));
  const ordem = (t: Titulo) => (!notas.has(t.nf) ? 2 : parcelaDe(t.titulo) === 3 ? 0 : 1);
  const [melhor] = grupo.titulos
    .filter((t) => t.livre && t.saldo > total)
    .sort((a, b) => ordem(a) - ordem(b) || (ordem(a) === 1 ? parcelaDe(b.titulo) - parcelaDe(a.titulo) : 0) || a.vencimento.localeCompare(b.vencimento));
  if (!melhor) return { aps, titulo: null, motivo: `Nenhum boleto a vencer comporta ${dinheiro(total)}. Desmarque alguma AP.` };
  const motivo = ordem(melhor) < 2 ? `Sugerido: mesma nota da AP, parcela ${parcelaDe(melhor.titulo)}.` : 'Sugerido: o boleto que vence primeiro.';
  return { aps, titulo: melhor.titulo, motivo };
}
