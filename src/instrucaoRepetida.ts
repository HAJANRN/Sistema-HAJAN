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

const DIAS_DA_CARGA = 15;
const distantes = (a: string | null, b: string | null) =>
  Boolean(a && b) && Math.abs(Date.parse(a!.slice(0, 10)) - Date.parse(b!.slice(0, 10))) > DIAS_DA_CARGA * 864e5;

/**
 * Para o aviso fixo: id do pedido → os outros com a mesma Inst. Filial. Só entre embarques próximos,
 * porque o número da instrução volta a ser usado meses depois.
 */
export function instrucoesRepetidas(pedidos: PedidoComInstrucao[]): Map<string, PedidoComAMesmaInstrucao[]> {
  const porInstrucao = new Map<string, PedidoComInstrucao[]>();
  for (const pedido of pedidos) {
    const digitos = soDigitos(pedido.branchInstruction);
    if (digitos.length < MIN_DIGITOS) continue;
    porInstrucao.set(digitos, [...(porInstrucao.get(digitos) ?? []), pedido]);
  }
  const resultado = new Map<string, PedidoComAMesmaInstrucao[]>();
  for (const grupo of porInstrucao.values()) {
    for (const atual of grupo) {
      const outros = new Map(
        grupo
          .filter((p) => p.number !== atual.number && !distantes(p.shipDate, atual.shipDate))
          .map((p) => [p.number, { number: p.number, route: p.route, shipDate: p.shipDate }]),
      );
      if (outros.size) resultado.set(atual.id, [...outros.values()]);
    }
  }
  return resultado;
}

const diaMes = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().slice(0, 2).join('/') : 'sem data');

export function perguntaInstrucaoRepetida(texto: string, outros: PedidoComAMesmaInstrucao[]): string {
  const onde = outros.map((o) => `${o.number} (${o.route}, embarque ${diaMes(o.shipDate)})`).join(', ');
  return `A Inst. Filial ${texto} já está no pedido ${onde}. Salvar mesmo assim?`;
}
