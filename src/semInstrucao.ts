/** Pedido de caixaria que ainda precisa de Inst. Filial. */
export const faltaInstrucao = (pedido: { semInstrucao?: boolean; branchInstruction: string | null }) =>
  Boolean(pedido.semInstrucao) && !pedido.branchInstruction?.trim();

/** Quantos pedidos faltam: revisões do mesmo número na mesma unidade contam uma vez. */
export const contarSemInstrucao = (
  pedidos: { semInstrucao?: boolean; branchInstruction: string | null; number: number; route: string }[],
) => new Set(pedidos.filter(faltaInstrucao).map((p) => `${p.number}|${p.route}`)).size;
