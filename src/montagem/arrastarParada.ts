/**
 * Nova posição de quem está sendo arrastado: quantas das outras paradas têm o meio antes do
 * ponteiro. Comparar com o meio (e não com a borda) evita ficar indo e voltando entre paradas
 * de tamanhos diferentes. Serve para a lista (eixo vertical) e para o caminhão (horizontal).
 */
export function posicaoPeloPonteiro(meiosDasOutras: number[], ponteiro: number): number {
  return meiosDasOutras.filter((meio) => meio < ponteiro).length;
}

/** Leva a parada `chave` para `posicao`, sem alterar a lista original; nada muda devolve a mesma. */
export function moverParaPosicao<T extends { chave: string }>(paradas: T[], chave: string, posicao: number): T[] {
  const de = paradas.findIndex((p) => p.chave === chave);
  if (de < 0) return paradas;
  const destino = Math.min(Math.max(posicao, 0), paradas.length - 1);
  if (destino === de) return paradas;
  const nova = [...paradas];
  const [item] = nova.splice(de, 1);
  nova.splice(destino, 0, item);
  return nova;
}
