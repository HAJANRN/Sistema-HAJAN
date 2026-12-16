import type { Ap, Grupo, Titulo } from './tipos.ts';

export const dinheiro = (centavos: number): string =>
  `R$ ${(centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const dataBr = (iso: string): string => iso.slice(0, 10).split('-').reverse().join('/');

/** "0100000000-003" → 3 */
export const parcelaDe = (titulo: string): number => Number(titulo.split('-')[1]) || 1;

/** Dos maiores para os menores, os créditos que juntos ainda cabem no teto (o desconto tem de ser menor que o boleto). */
function osQueCabem(aps: Ap[], teto: number): Ap[] {
  let soma = 0;
  const escolhidos = new Set(
    [...aps]
      .sort((a, b) => b.saldo - a.saldo)
      .filter((a) => {
        if (soma + a.saldo >= teto) return false;
        soma += a.saldo;
        return true;
      }),
  );
  return aps.filter((a) => escolhidos.has(a));
}

/**
 * Todas as APs assinadas e livres do grupo (ou, se não couberem num boleto só, as que cabem), e o boleto que
 * as comporta: de preferência o da mesma nota (3ª parcela, depois as outras da maior para a menor); senão, o
 * que vence primeiro.
 */
export function sugerir(grupo: Grupo): { aps: string[]; titulo: string | null; motivo: string } {
  const assinadas = grupo.aps.filter((a) => a.livre && a.assinada);
  if (!assinadas.length) return { aps: [], titulo: null, motivo: 'Nenhum crédito assinado e livre neste cliente.' };
  const livres = grupo.titulos.filter((t) => t.livre);
  const cabem = osQueCabem(assinadas, Math.max(0, ...livres.map((t) => t.saldo)));
  // nenhum cabe: devolve todos, para a tela mostrar o que está sobrando
  const usaveis = cabem.length ? cabem : assinadas;
  const aps = usaveis.map((a) => a.titulo);
  const total = usaveis.reduce((soma, a) => soma + a.saldo, 0);
  const notas = new Set(usaveis.map((a) => a.nf).filter(Boolean));
  const ordem = (t: Titulo) => (!notas.has(t.nf) ? 2 : parcelaDe(t.titulo) === 3 ? 0 : 1);
  const [melhor] = livres
    .filter((t) => t.saldo > total)
    .sort((a, b) => ordem(a) - ordem(b) || (ordem(a) === 1 ? parcelaDe(b.titulo) - parcelaDe(a.titulo) : 0) || a.vencimento.localeCompare(b.vencimento));
  if (!melhor) return { aps, titulo: null, motivo: `Nenhum boleto a vencer comporta ${dinheiro(total)}.` };
  const porque = ordem(melhor) < 2 ? `mesma nota da devolução, parcela ${parcelaDe(melhor.titulo)}` : 'é o que vence primeiro';
  const sobra = usaveis.length < assinadas.length ? ' Marquei só os créditos que cabem nele.' : '';
  return { aps, titulo: melhor.titulo, motivo: `Sugerido: ${porque}.${sobra}` };
}
