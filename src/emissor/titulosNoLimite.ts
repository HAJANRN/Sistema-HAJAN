import { formatarMoeda } from './formato.ts';

/** Títulos HAJAN em aberto do grupo, com a data da posição; `acima` quando passam do limite cadastrado. */
export function textoDosTitulos(
  valor: number | undefined,
  posicaoEm: string | null | undefined,
  limite: number,
): { texto: string; acima: boolean } | null {
  if (valor === undefined) return null;
  const dia = posicaoEm ? posicaoEm.slice(0, 10).split('-').reverse().slice(0, 2).join('/') : '';
  const texto = `títulos HAJAN R$ ${formatarMoeda(valor)}${dia ? ` · posição ${dia}` : ''}`;
  return { texto, acima: limite > 0 && valor > limite };
}
