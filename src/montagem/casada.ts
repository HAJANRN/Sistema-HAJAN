/**
 * Boi casado e vaca casada: cada uma gera 2 dianteiros, 2 traseiros e 2 pontas de agulha dos
 * códigos casados.
 */
import type { ProdutoBase } from '../emissor/tipos';

export type TipoCasada = 'boi' | 'vaca';

export const PECAS_POR_CASADA = 2;

export const CASADAS: Record<TipoCasada, { nome: string; codigos: [string, string, string] }> = {
  // dianteiro, traseiro, ponta de agulha
  boi: { nome: 'Boi casado', codigos: ['358723', '371833', '371831'] },
  vaca: { nome: 'Vaca casada', codigos: ['367646', '366073', '366081'] },
};

/** Para quem só aceita sem fralda, a ponta de agulha do boi (código negativo: versão em peça). */
const AGULHA_SEM_FRALDA = ['-367630', '367630'];

/** Os três produtos que entram na loja, ou null se algum não está no cadastro. */
export function produtosDaCasada(tipo: TipoCasada, catalogo: ProdutoBase[], semFralda = false): ProdutoBase[] | null {
  const achar = (codigos: string[]) => codigos.map((codigo) => catalogo.find((p) => p.codigo === codigo)).find(Boolean);
  const [dianteiro, traseiro, agulha] = CASADAS[tipo].codigos;
  const produtos = [achar([dianteiro]), achar([traseiro]), achar(tipo === 'boi' && semFralda ? AGULHA_SEM_FRALDA : [agulha])];
  return produtos.every((p) => p !== undefined) ? (produtos as ProdutoBase[]) : null;
}
