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
  preco: number | null;
  regua: number | null;
}

/** Resposta de GET /api/estoque/disponivel. */
export interface ProdutosDisponiveis {
  planilha: string;
  data: string;
  temperatura: string;
  vigencia: string | null;
  validaAte: string | null;
  produtos: ProdutoDisponivel[];
}
