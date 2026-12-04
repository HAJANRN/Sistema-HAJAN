/** Produtos PÇS da última entrega de cada loja, pela chave do cliente (vem do servidor). */
export type Costume = Record<string, { codigos: string[]; numero: string; data: string }>;

export interface SugestaoCostume {
  chave: string;
  codigos: string[];
  de: 'loja' | 'grupo';
}

/**
 * Produto de costume de cada parada sem produto: o da própria loja; sem histórico, o mais comum
 * entre as outras lojas do grupo (empate: o mais recente); sem nada, a parada vai para `semHistorico`.
 * Parada que já tem produto fica de fora das duas listas.
 */
export function sugerirCostume(
  paradas: { chave: string; grupo_id: number | null; temProduto: boolean }[],
  costume: Costume,
  /** Chave(s) do cliente da loja, na ordem de preferência (ex.: cliente do cadastro, depois código da loja). */
  chaveClienteDa: (chaveLoja: string) => string | null | (string | null)[],
  lojasDoGrupo: (grupoId: number) => string[],
): { sugestoes: SugestaoCostume[]; semHistorico: string[] } {
  const sugestoes: SugestaoCostume[] = [];
  const semHistorico: string[] = [];
  const daLoja = (chave: string) => {
    const chaves = ([] as (string | null)[]).concat(chaveClienteDa(chave));
    for (const cliente of chaves) if (cliente && costume[cliente]) return costume[cliente];
    return undefined;
  };

  for (const parada of paradas) {
    if (parada.temProduto) continue;
    const propria = daLoja(parada.chave);
    if (propria) {
      sugestoes.push({ chave: parada.chave, codigos: [...propria.codigos], de: 'loja' });
      continue;
    }
    const contagem = new Map<string, { vezes: number; data: string; numero: string }>();
    if (parada.grupo_id != null) {
      for (const outra of lojasDoGrupo(parada.grupo_id)) {
        if (outra === parada.chave) continue;
        const registro = daLoja(outra);
        if (!registro) continue;
        for (const codigo of new Set(registro.codigos)) {
          const atual = contagem.get(codigo) ?? { vezes: 0, data: '', numero: '' };
          const maisNovo = registro.data > atual.data || (registro.data === atual.data && registro.numero > atual.numero);
          contagem.set(codigo, {
            vezes: atual.vezes + 1,
            data: maisNovo ? registro.data : atual.data,
            numero: maisNovo ? registro.numero : atual.numero,
          });
        }
      }
    }
    const vencedor = [...contagem].sort(
      ([, a], [, b]) => b.vezes - a.vezes || b.data.localeCompare(a.data) || b.numero.localeCompare(a.numero),
    )[0];
    if (vencedor) sugestoes.push({ chave: parada.chave, codigos: [vencedor[0]], de: 'grupo' });
    else semHistorico.push(parada.chave);
  }
  return { sugestoes, semHistorico };
}
