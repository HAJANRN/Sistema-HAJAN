import type { Order } from './types';

type PedidoComInstrucao = Pick<Order, 'id' | 'number' | 'route' | 'shipDate' | 'branchInstruction'>;
export interface PedidoComAMesmaInstrucao {
  number: number;
  route: string;
  shipDate: string | null;
}

const MIN_DIGITOS = 4;
const soDigitos = (texto: string | null | undefined) => String(texto ?? '').replace(/\D/g, '');

/** Outros pedidos com a mesma Inst. Filial (só os dígitos contam: "984.917" é "984917"). */
export function outrosComAInstrucao(
  pedidos: PedidoComInstrucao[],
  atualId: string,
  texto: string,
): PedidoComAMesmaInstrucao[] {
  const alvo = soDigitos(texto);
  const numeroAtual = pedidos.find((pedido) => pedido.id === atualId)?.number;
  if (alvo.length < MIN_DIGITOS) return [];
  return pedidos
    .filter((pedido) => pedido.id !== atualId && soDigitos(pedido.branchInstruction) === alvo)
    // outra revisão do mesmo pedido (R0/R1) repete a instrução de propósito
    .filter((pedido) => pedido.number !== numeroAtual)
    .map(({ number, route, shipDate }) => ({ number, route, shipDate }));
}

const diaMes = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().slice(0, 2).join('/') : 'sem data');

export function perguntaInstrucaoRepetida(texto: string, outros: PedidoComAMesmaInstrucao[]): string {
  const onde = outros.map((o) => `${o.number} (${o.route}, embarque ${diaMes(o.shipDate)})`).join(', ');
  return `A Inst. Filial ${texto} já está no pedido ${onde}. Salvar mesmo assim?`;
}
