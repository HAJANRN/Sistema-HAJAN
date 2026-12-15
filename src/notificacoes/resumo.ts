/** Deixa o aviso curto e descobre de que pedido ele fala, para o clique abrir direto nele. */
import type { Order, OrderType } from '../types.ts';

const TIPOS: Record<string, OrderType> = { caixaria: 'CXS', charque: 'CHQ', SPG: 'SPG', PCS: 'PCS' };
const DE_PEDIDO = /^Pedido (\d+) \((caixaria|charque|SPG|PCS)\): (agendar|faturado|prorrogação respondida|prorrogação sem resposta)\b ?(.*)$/s;
const ACAO: Record<string, string> = {
  agendar: 'Agendar entrega',
  faturado: 'Pedido faturado',
  'prorrogação respondida': 'Prorrogação respondida',
  'prorrogação sem resposta': 'Prorrogação sem resposta',
};

export interface PedidoDoAviso {
  tipo: OrderType;
  numero: number;
}

export interface ResumoNotificacao {
  titulo: string;
  detalhe: string;
  pedido: PedidoDoAviso | null;
  nomes: string[];
}

/** "ESC JBS - Rep (0) LOJA" → "LOJA": no aviso interessa a loja. */
const semEsc = (nome: string) => nome.replace(/^ESC\b.*?\(\d+\)\s*/i, '') || nome;

export function resumirNotificacao({ titulo, mensagem }: { titulo: string; mensagem: string }): ResumoNotificacao {
  const linhas = [...new Set(mensagem.split('\n').map((l) => l.trim()).filter(Boolean))];
  const doPedido = DE_PEDIDO.exec(titulo);
  if (!doPedido) return { titulo, detalhe: linhas[0] ?? '', pedido: null, nomes: [] };
  const [, numero, tipo, acao, resto] = doPedido;
  const nomes = linhas.length ? linhas : [resto];
  return {
    titulo: ACAO[acao],
    detalhe: nomes.length > 1 ? `${semEsc(nomes[0])} +${nomes.length - 1}` : semEsc(nomes[0]),
    pedido: { tipo: TIPOS[tipo], numero: Number(numero) },
    nomes,
  };
}

/** Pelo número e tipo (a revisão muda o id); empate: quem tem o cliente do aviso, depois o mais recente. */
export function acharPedido(pedidos: Order[], alvo: PedidoDoAviso, nomes: string[]): Order | undefined {
  const temNome = (p: Order) => p.deliveries.some((e) => nomes.includes(e.name));
  return pedidos
    .filter((p) => p.number === alvo.numero && p.type === alvo.tipo)
    .sort((a, b) => Number(temNome(b)) - Number(temNome(a)) || String(b.deliveryDate).localeCompare(String(a.deliveryDate)))[0];
}

interface Aviso {
  id: number;
  titulo: string;
  mensagem: string;
  lida: boolean;
}

/** Um aviso por pedido (o mais novo vem primeiro); `ids` leva os repetidos para marcar juntos. */
export function juntarAvisos<T extends Aviso>(itens: T[]) {
  const grupos = new Map<string, T & { ids: number[] }>();
  for (const item of itens) {
    const { pedido, titulo } = resumirNotificacao(item);
    // o mesmo número fatura por rota: cada uma tem os seus clientes
    const rota = titulo === ACAO.faturado ? item.mensagem : '';
    const chave = pedido ? `${titulo}-${pedido.tipo}-${pedido.numero}-${rota}` : `id-${item.id}`;
    const atual = grupos.get(chave);
    grupos.set(
      chave,
      atual ? { ...atual, ids: [...atual.ids, item.id], lida: atual.lida && item.lida } : { ...item, ids: [item.id] },
    );
  }
  return [...grupos.values()];
}
