/** Formas devolvidas por /api/anomalias/abatimentos (ver server/abatimentos/abatimentos.js). Dinheiro em centavos. */
export interface Ap {
  titulo: string;
  loja: string;
  lojaNome: string;
  grupo: string;
  saldo: number;
  assinada: boolean;
  /** nota de origem da devolução */
  nf: string;
  nfd: string;
  ocorrencia: string;
  lancamento: string;
  livre: boolean;
}

export interface Titulo {
  titulo: string;
  loja: string;
  lojaNome: string;
  grupo: string;
  nf: string;
  vencimento: string;
  saldo: number;
  cnpj: string;
  livre: boolean;
}

export interface Grupo {
  grupo: string;
  nome: string;
  aps: Ap[];
  titulos: Titulo[];
  disponivel: number;
  semAssinatura: number;
}

export interface Devolucao {
  nfd: string;
  nfOrigem: string;
  cliente: string;
  valor: number;
  situacao: string;
  dias: number;
  ra: string;
}

export interface Pedido {
  id: number;
  titulo: string;
  nf: string;
  vencimento: string;
  grupoNome: string;
  cliente: { nome: string; codigo: string };
  aps: { titulo: string; valor: number; nfd: string }[];
  total: number;
  saldoBase: number;
  situacao: 'pedido' | 'entrou' | 'conferir' | 'cancelado';
  criadoEm: string;
  por: string;
  /** Pedido mandado por e-mail, sem passar pela tela. */
  foraDoSistema?: boolean;
  /** A posição de títulos mostrou o boleto baixado no valor pedido. */
  prova?: { em: string; quitado: number };
  /** Data da resposta "Abatimento acatado" da JBS. */
  aceitoEm?: string;
  /** Marcado como feito pela tela, sem resposta lida. */
  aMao?: boolean;
}

export type TipoPlanilha = 'ap' | 'titulos' | 'ra';

export interface Painel {
  importadas: Record<TipoPlanilha, string | null>;
  grupos: Grupo[];
  devolucoes: Devolucao[];
  pedidos: Pedido[];
}

export interface Selecao {
  titulo: string;
  aps: string[];
}
