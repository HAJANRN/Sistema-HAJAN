/** Quadros das instruções fechadas carregadas na tela: ordem, qual está aberto e releitura. */
import type { StatusJbs } from './tipos';

interface Quadro<M> {
  montado: M | null;
}

/** O que ainda falta fazer fica em cima; instrução que já virou pedido vai para o fim. */
export function ordenarQuadros<Q extends Quadro<{ status: Pick<StatusJbs, 'tipo'> }>>(quadros: Q[]): Q[] {
  const feito = (q: Q) => Number(q.montado?.status.tipo === 'gerado');
  return [...quadros].sort((a, b) => feito(a) - feito(b));
}

/** `escolhido` indefinido = ninguém clicou: um quadro só abre sozinho, vários começam fechados. */
export function quadroAberto(escolhido: string | null | undefined, chaves: string[]): string | null {
  if (escolhido !== undefined) return escolhido;
  return chaves.length === 1 ? chaves[0] : null;
}

export function pesoDaInstrucao({ linhas }: { linhas: { peso: number }[] }): number {
  return linhas.reduce((soma, linha) => soma + linha.peso, 0);
}

/** Lê de novo cada instrução, uma por vez; a que falhar continua como estava. */
export async function relerQuadros<M, Q extends Quadro<M>>(
  quadros: Q[],
  ler: (quadro: Q) => Promise<M | null | undefined>,
): Promise<{ quadros: Q[]; falhas: number }> {
  const relidos: Q[] = [];
  let falhas = 0;
  for (const quadro of quadros) {
    if (!quadro.montado) {
      relidos.push(quadro);
      continue;
    }
    try {
      const montado = await ler(quadro);
      relidos.push(montado ? { ...quadro, montado } : quadro);
    } catch {
      falhas += 1;
      relidos.push(quadro);
    }
  }
  return { quadros: relidos, falhas };
}

/** Troca só os quadros que continuam os mesmos de quando a releitura começou (`antigos[i]` → `relidos[i]`). */
export function aplicarRelidos<Q>(atuais: Q[], antigos: Q[], relidos: Q[]): Q[] {
  const troca = new Map(antigos.map((antigo, i) => [antigo, relidos[i]]));
  return atuais.map((quadro) => troca.get(quadro) ?? quadro);
}
