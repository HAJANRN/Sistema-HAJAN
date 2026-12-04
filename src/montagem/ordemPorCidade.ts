import { chaveCidade, distanciaKm, type Coordenada } from './coordenadas.ts';

type ParadaComCidade = { chave: string; nome: string; cidade: string | null; uf: string | null };
type BuscaCoordenada = (cidade: string | null, uf: string | null) => Coordenada | null;

/**
 * Ordem de entrega por cidade: parte da saída e vai sempre para a cidade mais próxima (linha reta)
 * ainda não visitada. Dentro da cidade vale a posição do histórico (sem histórico no fim). Cidades
 * sem localização vão depois, na ordem em que estavam; escritório por último.
 */
export function ordenarPorDistancia<T extends ParadaComCidade>(
  paradas: T[],
  saida: Coordenada,
  coordenadaDe: BuscaCoordenada,
  posicaoDe: (parada: T) => number | null,
  ehEscritorio: (nome: string) => boolean,
): { paradas: T[]; semCoordenada: string[] } {
  const cidades = new Map<string, { coordenada: Coordenada; paradas: T[] }>();
  const semLocal: T[] = [];
  const escritorio: T[] = [];
  const semCoordenada = new Set<string>();

  for (const parada of paradas) {
    if (ehEscritorio(parada.nome)) {
      escritorio.push(parada);
      continue;
    }
    const chave = chaveCidade(parada.cidade, parada.uf);
    const coordenada = chave ? coordenadaDe(parada.cidade, parada.uf) : null;
    if (!chave || !coordenada) {
      semLocal.push(parada);
      semCoordenada.add(parada.cidade?.trim() ? [parada.cidade.trim(), parada.uf?.trim()].filter(Boolean).join('/') : 'sem cidade');
      continue;
    }
    const cidade = cidades.get(chave) ?? { coordenada, paradas: [] };
    cidade.paradas.push(parada);
    cidades.set(chave, cidade);
  }

  const ordem: T[] = [];
  const faltam = [...cidades.values()];
  let atual = saida;
  while (faltam.length) {
    let melhor = 0;
    for (let i = 1; i < faltam.length; i++) {
      if (distanciaKm(atual, faltam[i].coordenada) < distanciaKm(atual, faltam[melhor].coordenada)) melhor = i;
    }
    const [proxima] = faltam.splice(melhor, 1);
    const posicao = (p: T) => posicaoDe(p) ?? Infinity;
    ordem.push(...[...proxima.paradas].sort((a, b) => posicao(a) - posicao(b)));
    atual = proxima.coordenada;
  }

  return { paradas: [...ordem, ...semLocal, ...escritorio], semCoordenada: [...semCoordenada] };
}

export type UnidadePcs = { sigla: string; nome: string; cidade: string | null; uf: string | null };

/** Ponto de partida da carga: a cidade da unidade (sigla da rota) no cadastro de unidades. */
export function saidaDaCarga(
  rota: string | null | undefined,
  unidades: UnidadePcs[],
  coordenadaDe: BuscaCoordenada,
): { ok: true; coordenada: Coordenada; rotulo: string } | { ok: false; motivo: string } {
  const sigla = String(rota ?? '').trim().toUpperCase();
  if (!sigla) return { ok: false, motivo: 'Escolha a rota (unidade de saída) na etapa 1.' };
  const unidade = unidades.find((u) => String(u.sigla ?? '').trim().toUpperCase() === sigla);
  if (!unidade) return { ok: false, motivo: `A unidade ${sigla} não está no cadastro de unidades.` };
  const cidade = unidade.cidade?.trim();
  const uf = unidade.uf?.trim();
  if (!cidade || !uf) return { ok: false, motivo: `Cadastre a cidade e a UF da unidade ${sigla}.` };
  const coordenada = coordenadaDe(cidade, uf);
  if (!coordenada) return { ok: false, motivo: `Cidade da unidade ${sigla} (${cidade}/${uf}) não achada na lista do IBGE.` };
  return { ok: true, coordenada, rotulo: `${sigla} – ${cidade}/${uf}` };
}

/** Ordem por distância da carga inteira: saída pela rota da própria carga e aviso pronto para a tela. */
export function ordemDaCarga<T extends ParadaComCidade>(
  carga: { rota: string | null; paradas: T[] },
  unidades: UnidadePcs[],
  coordenadaDe: BuscaCoordenada,
  posicaoDe: (parada: T) => number | null,
  ehEscritorio: (nome: string) => boolean,
): { paradas: T[] | null; aviso: string | null } {
  const saida = saidaDaCarga(carga.rota, unidades, coordenadaDe);
  if (!saida.ok) return { paradas: null, aviso: saida.motivo };
  const r = ordenarPorDistancia(carga.paradas, saida.coordenada, coordenadaDe, posicaoDe, ehEscritorio);
  return { paradas: r.paradas, aviso: r.semCoordenada.length ? `Sem localização, ficaram no fim: ${r.semCoordenada.join(', ')}.` : null };
}
