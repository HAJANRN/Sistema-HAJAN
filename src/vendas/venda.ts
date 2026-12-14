/** Regras da tela de vendas de grandes contas (planilha "Pedidos - Grandes Contas" da JBS). */
import { converterNumero } from '../emissor/formato.ts';
import type { ClienteBase, ProdutoBase } from '../emissor/tipos';

export const MAX_CLIENTES = 10;
export const MAX_PRODUTOS = 59;

/** Códigos de unidade do modelo (comentário da coluna CÓD na planilha da JBS). */
export const CODIGOS_UNIDADE = [
  { valor: '1', rotulo: '1 · volume e preço em KG' },
  { valor: '4', rotulo: '4 · volume em caixa, preço em KG' },
  { valor: '51', rotulo: '51 · volume e preço de caixa' },
] as const;

export interface ClienteVenda {
  terceiro: string;
  nome: string;
  loja: string;
  pedido_cliente: string;
}

export interface ItemVenda {
  codigo: string;
  nome: string;
  preco: number;
  unidade_cod: string;
  unidade: string;
  min: number;
  max: number;
  qtds: number[];
}

export interface VendaForm {
  embarque: string;
  empresa: string;
  pedido_mae: string;
  vendedor: string;
  clientes: ClienteVenda[];
  itens: ItemVenda[];
}

export const clienteVazio = (): ClienteVenda => ({ terceiro: '', nome: '', loja: '', pedido_cliente: '' });

export const itemVazio = (clientes: number): ItemVenda => ({
  codigo: '',
  nome: '',
  preco: 0,
  unidade_cod: '1',
  unidade: 'kg',
  min: 1,
  max: 150,
  qtds: Array.from({ length: clientes }, () => 0),
});

export const vendaVazia = (embarque: string): VendaForm => ({
  embarque,
  empresa: '',
  pedido_mae: '',
  vendedor: '',
  clientes: [clienteVazio()],
  itens: [itemVazio(1)],
});

export function adicionarCliente(venda: VendaForm): VendaForm {
  if (venda.clientes.length >= MAX_CLIENTES) return venda;
  return {
    ...venda,
    clientes: [...venda.clientes, clienteVazio()],
    itens: venda.itens.map((item) => ({ ...item, qtds: [...item.qtds, 0] })),
  };
}

export function removerCliente(venda: VendaForm, indice: number): VendaForm {
  if (venda.clientes.length <= 1) return venda;
  return {
    ...venda,
    clientes: venda.clientes.filter((_, i) => i !== indice),
    itens: venda.itens.map((item) => ({ ...item, qtds: item.qtds.filter((_, i) => i !== indice) })),
  };
}

export function adicionarItem(venda: VendaForm): VendaForm {
  if (venda.itens.length >= MAX_PRODUTOS) return venda;
  return { ...venda, itens: [...venda.itens, itemVazio(venda.clientes.length)] };
}

export function removerItem(venda: VendaForm, indice: number): VendaForm {
  const itens = venda.itens.filter((_, i) => i !== indice);
  return { ...venda, itens: itens.length ? itens : [itemVazio(venda.clientes.length)] };
}

/** Número digitado em pt-BR ("12,5", "1.200"); vazio ou inválido vale 0. */
export const lerQuantidade = (texto: string): number => converterNumero(texto.trim().replace(/[.,]$/, '')) ?? 0;

/** Zero fica em branco; decimal com vírgula, para a leitura de volta não confundir com milhar. */
export const mostrarQuantidade = (n: number): string => (n ? String(n).replace('.', ',') : '');

export const totalItem = (item: ItemVenda) => item.qtds.reduce((soma, q) => soma + (Number(q) || 0), 0);

export const totalCliente = (venda: VendaForm, indice: number) =>
  venda.itens.reduce((soma, item) => soma + (Number(item.qtds[indice]) || 0), 0);

export const totalVenda = (venda: VendaForm) => venda.itens.reduce((soma, item) => soma + totalItem(item), 0);

/** "815 - NOME" (sugestão da lista) ou "815" → "815". */
export const codigoDigitado = (digitado: string) => digitado.trim().split(/\s+-\s+|\s/)[0] ?? '';

/** Cód JBS digitado → produto da base (nome e unidade). Aceita "815" ou "815 - NOME". */
export function produtoPeloCodigo(produtos: ProdutoBase[], digitado: string): ProdutoBase | null {
  const codigo = digitado.trim().split(/\s|-/)[0];
  if (!codigo) return null;
  return produtos.find((p) => p.codigo === codigo) ?? null;
}

/** Terceiro cód (ou "cód - nome") → cliente da base. */
export function clientePeloCodigo(clientes: ClienteBase[], digitado: string): ClienteBase | null {
  const codigo = digitado.trim().split(/\s|-/)[0];
  if (!codigo) return null;
  return clientes.find((c) => c.codigo === codigo) ?? null;
}

/** Venda salva → formulário (garante uma quantidade por cliente em cada produto). */
export function paraFormulario(venda: VendaForm): VendaForm {
  const n = venda.clientes.length;
  return {
    embarque: venda.embarque,
    empresa: venda.empresa,
    pedido_mae: venda.pedido_mae ?? '',
    vendedor: venda.vendedor ?? '',
    clientes: venda.clientes.map((c) => ({ ...clienteVazio(), ...c })),
    itens: venda.itens.map((item) => ({
      ...item,
      qtds: Array.from({ length: n }, (_, i) => Number(item.qtds[i]) || 0),
    })),
  };
}
