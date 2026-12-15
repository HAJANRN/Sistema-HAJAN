/** Descobre quais avisos acabaram de chegar, para aparecerem como pop-up no canto da tela. */

interface AvisoJuntado {
  ids: number[];
  lida: boolean;
}

export const maiorId = (ids: number[]) => ids.reduce((maior, id) => Math.max(maior, id), 0);

/** Não lidos com algum id acima do último já visto; sem marca ainda (primeira leitura), nenhum. */
export function avisosNovos<T extends AvisoJuntado>(avisos: T[], ultimoVisto: number | null): T[] {
  if (ultimoVisto === null) return [];
  return avisos.filter((aviso) => !aviso.lida && maiorId(aviso.ids) > ultimoVisto);
}
