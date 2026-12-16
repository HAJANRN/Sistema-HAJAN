import { agruparPor } from '../utils.ts';

/** Quantas peças (ou caixas) de cada produto estão no carro, somando todas as lojas. */
interface Linha {
  codigo: string;
  descricao: string;
  qtd: number;
  unidade: string;
  /** Kg por unidade da linha; 1 quando a linha está em kg. */
  peso: number;
}

interface Catalogo {
  unidade?: string | null;
  peso?: number | null;
}

export interface ContagemProduto {
  codigo: string;
  descricao: string;
  unidade: 'pç' | 'cx' | null;
  /** null: o produto é vendido só em kg. */
  quantidade: number | null;
  /** Alguma linha veio em kg e foi convertida pelo peso do cadastro. */
  aproximado: boolean;
  kg: number;
}

const normal = (unidade: string | null | undefined) => String(unidade ?? '').trim().toLowerCase();

function contarLinhas(linhas: Linha[], catalogo: Catalogo | undefined): ContagemProduto {
  const { codigo, descricao } = linhas[0];
  const kg = linhas.reduce((soma, l) => soma + l.qtd * l.peso, 0);
  const unidade = normal(catalogo?.unidade);
  const porPeca = Number(catalogo?.peso ?? 0);
  if (unidade !== 'pç' && unidade !== 'cx') return { codigo, descricao, unidade: null, quantidade: null, aproximado: false, kg };

  const emKg = linhas.filter((l) => normal(l.unidade) === 'kg');
  if (emKg.length && !(porPeca > 0)) return { codigo, descricao, unidade: null, quantidade: null, aproximado: false, kg };
  const contadas = linhas.reduce((soma, l) => soma + (normal(l.unidade) === 'kg' ? Math.round(l.qtd / porPeca) : l.qtd), 0);
  return { codigo, descricao, unidade, quantidade: contadas, aproximado: emKg.length > 0, kg };
}

export function pecasNoCarro(
  paradas: Array<{ produtos?: Linha[] | null }>,
  catalogoDe: (codigo: string) => Catalogo | undefined,
): ContagemProduto[] {
  const linhas = paradas.flatMap((p) => p.produtos ?? []).filter((l) => l.codigo && l.qtd > 0);
  return [...agruparPor(linhas, (l) => l.codigo).values()].map((grupo) => contarLinhas(grupo, catalogoDe(grupo[0].codigo)));
}

export function textoDaContagem({ quantidade, unidade, aproximado }: ContagemProduto): string {
  if (quantidade === null) return 'vendido em kg';
  const nomes = unidade === 'cx' ? ['caixa', 'caixas'] : ['peça', 'peças'];
  return `${aproximado ? 'cerca de ' : ''}${quantidade} ${nomes[quantidade === 1 ? 0 : 1]}`;
}
