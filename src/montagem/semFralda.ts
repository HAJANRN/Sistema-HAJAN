/**
 * Para quem só aceita ponta de agulha sem fralda (ver regrasClientes.ts): a de boi é trocada pela
 * "P. Agulha Boi S/ Fralda"; a de vaca não tem versão sem fralda e vira pendência.
 */
import type { ParadaPcs, ProdutoParadaPcs } from '../api';
import type { ProdutoBase } from '../emissor/tipos';

/**
 * A sem fralda. No cadastro que ainda separa kg e peça, o código negativo é a versão em peça;
 * no unificado só existe o primeiro, e a linha em kg leva peso 1.
 */
const EM_KG = '367630';
const EM_PECA = '-367630';

type Catalogo = Pick<ProdutoBase, 'codigo' | 'descricao' | 'unidade' | 'peso' | 'categoria'>[];

/** Nome limpo do produto se for ponta de agulha com osso (categoria PÇS), senão null. */
function nomeDaAgulha(item: ProdutoParadaPcs, catalogo: Catalogo): string | null {
  const produto = catalogo.find((p) => p.codigo === item.codigo);
  if (!produto || produto.categoria !== 'PÇS') return null;
  const nome = nomeLimpo(produto.descricao);
  return /\b(P|PONTA( DE)?) AGULHA\b/.test(nome) ? nome : null;
}

export const ehPontaDeAgulha = (item: ProdutoParadaPcs, catalogo: Catalogo) => nomeDaAgulha(item, catalogo) !== null;

/** Ponta de agulha com osso (categoria PÇS) que não é a sem fralda; as caixas desossadas ficam fora. */
function agulhaComFralda(item: ProdutoParadaPcs, catalogo: Catalogo): 'boi' | 'vaca' | null {
  const nome = nomeDaAgulha(item, catalogo);
  if (nome === null || /\b(S|SEM) FRALDA\b/.test(nome)) return null;
  return /\bVACA\b/.test(nome) ? 'vaca' : 'boi';
}

export const agulhaDeVaca = (item: ProdutoParadaPcs, catalogo: Catalogo) => agulhaComFralda(item, catalogo) === 'vaca';

/** Nome sem acento nem pontuação, para comparar. */
const nomeLimpo = (nome: string) =>
  nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();

const arredondar = (valor: number) => Math.round(valor * 1000) / 1000;

export function aplicarSemFralda<T extends ParadaPcs>(
  paradas: T[],
  catalogo: Catalogo,
  exige: (parada: T) => boolean,
): { paradas: T[]; trocas: string[] } {
  const trocas: string[] = [];
  const novas = paradas.map((parada) => {
    if (!exige(parada)) return parada;
    const produtos: ProdutoParadaPcs[] = [];
    let mudou = false;
    for (const original of parada.produtos ?? []) {
      let item = original;
      if (agulhaComFralda(original, catalogo) === 'boi') {
        const emKg = original.unidade.trim().toLowerCase() === 'kg';
        const emPeca = emKg ? undefined : catalogo.find((p) => p.codigo === EM_PECA);
        const alvo = emPeca ?? catalogo.find((p) => p.codigo === EM_KG);
        if (alvo) {
          item = { ...original, codigo: alvo.codigo, descricao: alvo.descricao, unidade: emKg ? 'kg' : alvo.unidade, peso: emKg ? 1 : alvo.peso };
          trocas.push(`${parada.nome}: ${original.descricao} → ${alvo.descricao}`);
          mudou = true;
        }
      }
      const igual = produtos.findIndex((p) => p.codigo === item.codigo && p.unidade === item.unidade);
      // a troca pode repetir a sem fralda que a loja já tinha: fica uma linha só
      if (igual >= 0 && (item.codigo === EM_KG || item.codigo === EM_PECA)) {
        produtos[igual] = { ...produtos[igual], qtd: arredondar(produtos[igual].qtd + item.qtd), preco: produtos[igual].preco || item.preco };
      } else {
        produtos.push(item);
      }
    }
    if (!mudou) return parada;
    const kg = arredondar(produtos.reduce((soma, p) => soma + p.qtd * p.peso, 0));
    return { ...parada, produtos, kg, origem_kg: 'produtos' as const };
  });
  return trocas.length ? { paradas: novas, trocas } : { paradas, trocas };
}
