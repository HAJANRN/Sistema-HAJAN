/** Texto da mensagem de estoque para o cliente (WhatsApp) e regras da seleção do painel. */
import type { ProdutoDisponivel } from './estoque';

export interface ItemMensagem {
  codigo: string;
  descricao: string;
  unidades: string[];
  /** Kg disponível por unidade (de todas as unidades do produto, não só das marcadas). */
  quantidades: Record<string, number>;
  /** Texto digitado (vem preenchido com o Preço Comercial da tabela da semana). */
  preco: string;
}

/** Aceita "24,9", "24.9" e "1.234,50"; vazio, zero, negativo ou texto inválido viram null. */
export function normalizarPreco(texto: string): number | null {
  const limpo = texto.trim();
  if (!limpo) return null;
  const virgulas = limpo.split(',').length - 1;
  if (virgulas > 1) return null;
  const n = Number(virgulas ? limpo.replace(/\./g, '').replace(',', '.') : limpo);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Tira o que o WhatsApp lê como formatação (negrito, itálico, tachado, código) dentro de um nome. */
export const escaparWhatsApp = (texto: string) => texto.replace(/[*_~`]/g, '');

const precoBr = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const kgInteiro = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 0 });

/** Linhas das unidades: uma por unidade com os kg (padrão) ou todas numa linha só. */
function linhasUnidades(item: ItemMensagem, comQuantidade: boolean): string[] {
  if (!comQuantidade) return [`• ${item.unidades.join(' · ')}`];
  return item.unidades.map((u) => {
    const kg = item.quantidades[u];
    return kg === undefined ? `• ${u}` : `• ${u} — ${kgInteiro(kg)} kg`;
  });
}

/** Mensagem pronta: produto em negrito, unidades com a quantidade disponível e o preço. Sem itens com unidade, texto vazio. */
export function montarMensagem(itens: ItemMensagem[], dataIso: string, { comQuantidade = true } = {}): string {
  const blocos = itens
    .filter((i) => i.unidades.length > 0)
    .map((i) => {
      const preco = normalizarPreco(i.preco);
      return [`*${escaparWhatsApp(i.descricao)}*`, ...linhasUnidades(i, comQuantidade), ...(preco === null ? [] : [`• R$ ${precoBr(preco)}/kg`])].join('\n');
    });
  if (!blocos.length) return '';
  const [, mes, dia] = dataIso.split('-');
  return [`*Disponível para você — ${dia}/${mes}*`, ...blocos].join('\n\n');
}

/** Depois de trocar data ou tipo: tira unidades que deixaram de ter estoque e produtos que ficaram sem nenhuma. */
export function podarSelecao(itens: ItemMensagem[], produtos: ProdutoDisponivel[]): ItemMensagem[] {
  const porCodigo = new Map(produtos.map((p) => [p.codigo, p]));
  return itens.flatMap((i) => {
    const produto = porCodigo.get(i.codigo);
    const unidades = i.unidades.filter((u) => produto?.unidades.includes(u));
    return produto && unidades.length ? [{ ...i, unidades, quantidades: produto.quantidades }] : [];
  });
}
