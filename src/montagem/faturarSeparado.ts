/**
 * Clientes que faturam dianteiro e traseiro num lugar e a ponta de agulha em outro (ver
 * regrasClientes.ts): os produtos da loja viram uma entrega por lugar de faturamento.
 */

export interface EntregaDividida<T> {
  cliente: string;
  destino: string;
  operacao: 3 | 9;
  produtos: T[];
}

export function dividirFaturamento<T>(
  produtos: T[],
  loja: string,
  lugares: { fatQuartos: string; fatAgulha: string },
  ehAgulha: (item: T) => boolean,
): EntregaDividida<T>[] {
  const grupos = new Map<string, T[]>();
  // dianteiro e traseiro primeiro, ponta de agulha depois
  for (const agulha of [false, true]) {
    const itens = produtos.filter((item) => ehAgulha(item) === agulha);
    if (!itens.length) continue;
    const lugar = (agulha ? lugares.fatAgulha : lugares.fatQuartos) || loja;
    grupos.set(lugar, [...(grupos.get(lugar) ?? []), ...itens]);
  }
  return [...grupos].map(([lugar, itens]) =>
    lugar === loja
      ? { cliente: loja, destino: '', operacao: 9, produtos: itens }
      : { cliente: lugar, destino: loja, operacao: 3, produtos: itens },
  );
}
