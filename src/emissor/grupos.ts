/** Cálculos da lista de grupos do relatório na tela Caixaria. */

interface Grupo {
  sigla: string;
  unidade: string;
  instFilial: string;
  status: { tipo: string };
  linhas: { peso: number }[];
  entregas: { placa?: string }[];
}

export const pesoDoGrupo = (grupo: Pick<Grupo, 'linhas'>): number =>
  grupo.linhas.reduce((soma, linha) => soma + linha.peso, 0);

export const placasDoGrupo = (grupo: Pick<Grupo, 'entregas'>): string[] => [
  ...new Set(grupo.entregas.map((e) => e.placa ?? '').filter(Boolean)),
];

/** "Sem pedido" é tudo que não está ligado a um pedido (a provável também). */
export function resumoDosGrupos(grupos: Grupo[]) {
  const semPedido = grupos.filter((g) => g.status.tipo !== 'gerado');
  return {
    total: grupos.length,
    semPedido: semPedido.length,
    comPedido: grupos.length - semPedido.length,
    pesoAGerar: semPedido.reduce((soma, g) => soma + pesoDoGrupo(g), 0),
  };
}

/** Posições dos grupos que casam com a busca por sigla, unidade ou Inst. Filial. */
export function indicesDaBusca(grupos: Grupo[], busca: string): number[] {
  const alvo = busca.trim().toLowerCase();
  return grupos.flatMap((g, i) =>
    !alvo || [g.sigla, g.unidade, g.instFilial].some((v) => v.toLowerCase().includes(alvo)) ? [i] : [],
  );
}
