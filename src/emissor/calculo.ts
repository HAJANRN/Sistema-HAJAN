import type { BaseEmissor, EntregaForm, PedidoForm, ProdutoForm, ResumoPedido } from './tipos';

export const CATEGORIAS = ['CXS', 'PÇS', 'CHQ', 'SPG'] as const;

/** Cliente ou destino de entrega ESC: não tem produtos, o peso é digitado. */
export function ehEsc(texto: string): boolean {
  return /^ESC(\s|$)/i.test(String(texto ?? '').trim());
}

/** Categoria do produto (comparação exata, como rotulo_categorias do Emissor); desconhecida fica de fora. */
export function categoriaDoProduto(categoria: string): (typeof CATEGORIAS)[number] | '' {
  const texto = String(categoria ?? '').trim().toUpperCase();
  return CATEGORIAS.find((item) => item === texto) ?? '';
}

/**
 * Categoria vazia na linha = herdada do catálogo. Com a base em mãos o resumo usa a
 * mesma regra do servidor (catálogo e, sem ele, PÇS); sem a base, a linha conta como
 * sem categoria — que é o fallback PÇS.
 */
export function categoriaDaLinha(produto: ProdutoForm, base?: BaseEmissor): string {
  return (
    categoriaDoProduto(produto.categoria) ||
    categoriaDoProduto(base?.produtos.find((p) => p.codigo === produto.codigo)?.categoria ?? '')
  );
}

export function categoriasDoPedido(pedido: PedidoForm, base?: BaseEmissor): string[] {
  const presentes = new Set<string>();
  for (const entrega of pedido.entregas) {
    if (ehEsc(entrega.cliente) || ehEsc(entrega.destino)) continue;
    for (const produto of entrega.produtos) {
      const categoria = categoriaDaLinha(produto, base);
      if (categoria) presentes.add(categoria);
    }
  }
  if (presentes.size === 0) presentes.add('PÇS');
  return CATEGORIAS.filter((c) => presentes.has(c));
}

export function rotuloCategorias(pedido: PedidoForm, base?: BaseEmissor): string {
  return categoriasDoPedido(pedido, base).join('-');
}

export function pesoEntrega(entrega: EntregaForm): number {
  if (ehEsc(entrega.cliente) || ehEsc(entrega.destino)) return Number(entrega.pesoManual ?? 0);
  return entrega.produtos.reduce((soma, p) => soma + p.qtd * p.peso, 0);
}

export function valorEntrega(entrega: EntregaForm): number {
  return entrega.produtos.reduce((soma, p) => soma + p.qtd * p.peso * p.preco, 0);
}

export function pesoTotal(pedido: PedidoForm): number {
  return pedido.entregas.reduce((soma, e) => soma + pesoEntrega(e), 0);
}

export function valorTotal(pedido: PedidoForm): number {
  return pedido.entregas.reduce((soma, e) => soma + valorEntrega(e), 0);
}

export function veiculoDoPeso(peso: number): 'Bi-truck' | 'Carreta' {
  return peso <= 18000 ? 'Bi-truck' : 'Carreta';
}

export function nfsRemessa(pedido: PedidoForm): number {
  return pedido.entregas.filter((e) => e.operacao !== 9).length;
}

export function resumoPedido(pedido: PedidoForm, base?: BaseEmissor): ResumoPedido {
  const peso = pesoTotal(pedido);
  return {
    categorias: rotuloCategorias(pedido, base),
    pesoTotal: peso,
    valor: valorTotal(pedido),
    veiculo: veiculoDoPeso(peso),
    entregas: pedido.entregas.length,
    nfsRemessa: nfsRemessa(pedido),
  };
}
