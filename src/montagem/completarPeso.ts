/**
 * "Completar 16.000 kg" da carne com osso: quando a carga está abaixo da meta, aumenta na mesma
 * proporção os produtos das lojas que podem mudar. Peça, caixa e kg sobem de um em um.
 */
import type { ParadaPcs } from '../api';

export const META_KG = 16000;

/** Clientes cuja quantidade não pode ser ajustada (nome sem acento nem pontuação). */
const FIXOS = [
  /\bMIRASSOL\b/,
  /\bI ?L\b.*\b(RUSSAS|ARACATI|LIMOEIRO)\b/,
  /\bSBC\b/,
  /\bCENTRAL DIST\w* QUEIROZ\b/,
  /\bJ ?L\b.*\b(J|JOAO) CAMARA\b/,
];

/** Nome sem acento nem pontuação, para comparar. */
export const nomeLimpo = (nome: string) =>
  nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();

/** Basta o nome da loja ou o do cliente no pedido estar na lista. */
export const quantidadeFixa = (...nomes: (string | null | undefined)[]) =>
  nomes.some((nome) => nome && FIXOS.some((fixo) => fixo.test(nomeLimpo(nome))));

const arredondar = (valor: number) => Math.round(valor * 1000) / 1000;

export interface Completado {
  paradas: ParadaPcs[];
  /** Quanto o peso da carga subiu, em kg. */
  acrescentado: number;
}

export function completarPeso(paradas: ParadaPcs[], fixa: (parada: ParadaPcs) => boolean, meta = META_KG): Completado {
  const falta = meta - paradas.reduce((soma, p) => soma + (p.kg ?? 0), 0);
  const linhas = paradas.flatMap((parada, p) =>
    quantidadeFixa(parada.nome, parada.cliente) || fixa(parada)
      ? []
      : (parada.produtos ?? []).flatMap((item, i) => (item.qtd > 0 && item.peso > 0 ? [{ p, i, item }] : [])),
  );
  const ajustavel = linhas.reduce((soma, l) => soma + l.item.qtd * l.item.peso, 0);
  if (falta <= 0 || ajustavel <= 0) return { paradas, acrescentado: 0 };

  const ideais = linhas.map((l) => (l.item.qtd * falta) / ajustavel);
  const mais = ideais.map(Math.floor);
  let resto = falta - linhas.reduce((soma, l, n) => soma + mais[n] * l.item.peso, 0);
  // o que sobrou do arredondamento: uma unidade nas linhas mais perto de ganhar, enquanto aproximar
  const ordem = linhas.map((_, n) => n).sort((a, b) => ideais[b] - mais[b] - (ideais[a] - mais[a]));
  for (const n of ordem) {
    const { peso } = linhas[n].item;
    if (Math.abs(resto - peso) < Math.abs(resto)) {
      mais[n] += 1;
      resto -= peso;
    }
  }

  // a linha mais leve (em geral em kg) fecha a diferença que sobrar, sem baixar o que foi pedido
  const leve = linhas.reduce((menor, l, n) => (l.item.peso < linhas[menor].item.peso ? n : menor), 0);
  const acerto = Math.max(Math.round(resto / linhas[leve].item.peso), -mais[leve]);
  mais[leve] += acerto;
  resto -= acerto * linhas[leve].item.peso;

  const extra = new Map(linhas.map((l, n) => [`${l.p}:${l.i}`, mais[n]]));
  const novas = paradas.map((parada, p) => {
    if (!linhas.some((l, n) => l.p === p && mais[n] > 0)) return parada;
    const produtos = (parada.produtos ?? []).map((item, i) => ({ ...item, qtd: arredondar(item.qtd + (extra.get(`${p}:${i}`) ?? 0)) }));
    const kg = arredondar(produtos.reduce((soma, item) => soma + item.qtd * item.peso, 0));
    return { ...parada, produtos, kg, origem_kg: 'produtos' as const };
  });
  return { paradas: novas, acrescentado: arredondar(falta - resto) };
}
