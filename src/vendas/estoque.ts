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

export interface EstoqueDisponivel {
  data: string;
  unidade: string;
  recebidoEm: string;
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

/** Texto simples para colar no e-mail ou WhatsApp do cliente: só o que tem disponível. */
export function textoParaCliente(estoque: { data: string; itens: ItemEstoque[] }): string {
  const linhas = estoque.itens
    .filter((i) => i.disponibilidade > 0)
    .map((i) => `${i.descricao}: ${kgBr(i.disponibilidade)} kg`);
  return [`Disponível em ${dataBr(estoque.data)}`, ...linhas].join('\n');
}
