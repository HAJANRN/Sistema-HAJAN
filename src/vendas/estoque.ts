/** Estoque disponível (planilha "Disponibilidade Congelado") mostrado na guia Vendas. */

export interface ItemEstoque {
  codigo: string;
  descricao: string;
  disponibilidade: number;
  estoquePronto: number;
  carteiraAlocada: number;
  reprocesso: number;
  producaoPrevista: number;
}

export interface FiltroEstoque {
  data: string;
  unidade: string;
  temperatura: string;
}

/** Planilha mais recente, com as opções de filtro e os itens do filtro escolhido. */
export interface EstoqueDisponivel {
  planilha: string;
  recebidoEm: string;
  datas: string[];
  unidades: string[];
  temperaturas: string[];
  selecionado: FiltroEstoque;
  itens: ItemEstoque[];
}

export type RespostaEstoque = EstoqueDisponivel | { vazio: true };

const semAcento = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

export const kgBr = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

export const dataBr = (iso: string) => {
  const [ano, mes, dia] = iso.split('-');
  return dia && mes && ano ? `${dia}/${mes}/${ano}` : iso;
};

/** A planilha repete o código no fim do nome; a tela mostra os dois separados. */
export function nomeSemCodigo(descricao: string, codigo: string): string {
  const sufixo = `(${codigo})`;
  const texto = descricao.trim();
  return texto.endsWith(sufixo) ? texto.slice(0, -sufixo.length).trim() || texto : texto;
}

/** Busca por código ou parte da descrição, sem acento nem caixa. */
export function filtrarEstoque(itens: ItemEstoque[], busca: string): ItemEstoque[] {
  const termo = semAcento(busca.trim());
  if (!termo) return itens;
  return itens.filter((i) => semAcento(i.codigo).includes(termo) || semAcento(i.descricao).includes(termo));
}

export const nomeTemperatura = (t: string) => (t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : t);

/** Texto simples para colar no e-mail ou WhatsApp do cliente: só o que tem disponível. */
export function textoParaCliente(estoque: { data: string; unidade?: string; temperatura?: string; itens: ItemEstoque[] }): string {
  const linhas = estoque.itens
    .filter((i) => i.disponibilidade > 0)
    .map((i) => `${i.descricao}: ${kgBr(i.disponibilidade)} kg`);
  const cabecalho = [`Disponível em ${dataBr(estoque.data)}`, estoque.unidade, estoque.temperatura && nomeTemperatura(estoque.temperatura)]
    .filter(Boolean)
    .join(' — ');
  return [cabecalho, ...linhas].join('\n');
}

/** Produto com as unidades que o têm disponível e o preço da tabela da semana (null se não estiver nela). */
export interface ProdutoDisponivel {
  codigo: string;
  descricao: string;
  unidades: string[];
  /** Kg disponível em cada unidade. */
  quantidades: Record<string, number>;
  preco: number | null;
  regua: number | null;
}

/** Resposta de GET /api/estoque/disponivel. */
export interface ProdutosDisponiveis {
  planilha: string;
  data: string;
  temperatura: string;
  datas: string[];
  temperaturas: string[];
  /** Unidades que têm algum produto com estoque nesta data e tipo. */
  unidades: string[];
  vigencia: string | null;
  validaAte: string | null;
  produtos: ProdutoDisponivel[];
}

export interface LinhaMatriz {
  produto: ProdutoDisponivel;
  /** Soma dos kg das unidades marcadas. */
  total: number;
}

/** Linhas da tabela: produtos com estoque em alguma unidade marcada (e que casam com a busca), com o total delas. */
export function linhasMatriz(produtos: ProdutoDisponivel[], unidades: string[], busca: string): LinhaMatriz[] {
  const termo = semAcento(busca.trim());
  return produtos.flatMap((produto) => {
    const total = unidades.reduce((soma, u) => soma + (produto.quantidades[u] ?? 0), 0);
    const casa = !termo || semAcento(produto.codigo).includes(termo) || semAcento(produto.descricao).includes(termo);
    return total > 0 && casa ? [{ produto, total }] : [];
  });
}

const UNIDADE_PADRAO = 'AFT';

/** Unidades marcadas depois de carregar: na primeira vez AFT (ou a primeira da lista); depois só tira as que sumiram. */
export function ajustarUnidades(marcadas: string[] | null, existentes: string[]): string[] {
  if (marcadas === null) return existentes.includes(UNIDADE_PADRAO) ? [UNIDADE_PADRAO] : existentes.slice(0, 1);
  return marcadas.filter((u) => existentes.includes(u));
}

export const ORDENS_ESTOQUE = [
  { valor: 'nome', nome: 'Nome (A a Z)' },
  { valor: 'mais-kg', nome: 'Quantidade decrescente (maior primeiro)' },
  { valor: 'menos-kg', nome: 'Quantidade crescente (menor primeiro)' },
  { valor: 'menor-preco', nome: 'Menor preço primeiro' },
  { valor: 'maior-preco', nome: 'Maior preço primeiro' },
] as const;

export type OrdemEstoque = (typeof ORDENS_ESTOQUE)[number]['valor'];

/** Preço ausente vai para o fim nos dois sentidos. */
const porPreco = (sentido: 1 | -1) => (a: LinhaMatriz, b: LinhaMatriz) => {
  const [x, y] = [a.produto.preco, b.produto.preco];
  if (x === null || y === null) return Number(x === null) - Number(y === null);
  return sentido * (x - y);
};

const COMPARAR: Record<OrdemEstoque, (a: LinhaMatriz, b: LinhaMatriz) => number> = {
  nome: (a, b) => a.produto.descricao.localeCompare(b.produto.descricao, 'pt-BR'),
  'mais-kg': (a, b) => b.total - a.total,
  'menos-kg': (a, b) => a.total - b.total,
  'menor-preco': porPreco(1),
  'maior-preco': porPreco(-1),
};

export function ordenarLinhas(linhas: LinhaMatriz[], ordem: OrdemEstoque): LinhaMatriz[] {
  return [...linhas].sort(COMPARAR[ordem]);
}
