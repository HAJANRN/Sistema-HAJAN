import type { CampoTexto } from './formulario.ts';
import { atrasada, diasParada, ETAPAS, type Anomalia, type Etapa, type EtapaAnomalia } from './regras.ts';

export interface FiltroFila {
  /** '' = tudo o que está em andamento. */
  etapa: EtapaAnomalia | '';
  soAtrasadas: boolean;
  /** Há texto na busca: sem etapa escolhida, procura também nas encerradas e canceladas. */
  buscando?: boolean;
}

const aberta = (a: Anomalia) => a.etapa !== 'encerrada' && a.etapa !== 'cancelada';

/** A lista como fila de trabalho: quantas há em cada etapa e o que pede atenção primeiro. */
export function montarFila(lista: Anomalia[], { etapa, soAtrasadas, buscando }: FiltroFila, prazos: Partial<Record<Etapa, number | null>>, agora: Date) {
  const porEtapa = Object.fromEntries([...ETAPAS, 'cancelada'].map((e) => [e, 0])) as Record<EtapaAnomalia, number>;
  for (const a of lista) porEtapa[a.etapa] += 1;
  const vencidas = new Set(lista.filter((a) => atrasada(a, prazos, agora)).map((a) => a.id));
  const linhas = lista
    .filter((a) => (etapa ? a.etapa === etapa : aberta(a) || (Boolean(buscando) && !soAtrasadas)) && (!soAtrasadas || vencidas.has(a.id)))
    .sort((a, b) => Number(vencidas.has(b.id)) - Number(vencidas.has(a.id)) || diasParada(b, agora) - diasParada(a, agora));
  return { linhas, porEtapa, emAndamento: lista.filter(aberta).length, atrasadas: vencidas.size };
}

export const ORDENS = [
  { campo: 'parada', rotulo: 'Parada há mais tempo' },
  { campo: 'cliente', rotulo: 'Cliente' },
  { campo: 'nf', rotulo: 'NF' },
  { campo: 'ce', rotulo: 'CE' },
  { campo: 'valor', rotulo: 'Valor' },
  { campo: 'vencimento', rotulo: 'Vencimento' },
] as const;
export type Ordem = { campo: (typeof ORDENS)[number]['campo']; inverso: boolean };

/** "1130/26" vira um número que ordena por ano e depois pela CE. */
const chaveCe = (ce: string) => {
  const [numero, ano] = ce.split('/');
  return Number(ano ?? 0) * 1e6 + Number(numero.replace(/\D/g, ''));
};

// sentido natural de cada botão: nome de A a Z, números do maior para o menor, vencimento mais próximo primeiro
const CHAVES: Record<Exclude<Ordem['campo'], 'parada'>, [(a: Anomalia) => string | number | null, number]> = {
  cliente: [(a) => a.cliente || null, 1],
  nf: [(a) => Number(a.nf) || null, -1],
  ce: [(a) => (a.ce ? chaveCe(a.ce) : null), -1],
  valor: [(a) => a.valor_faturado, -1],
  vencimento: [(a) => a.vencimento_titulo || null, 1],
};

/** 'parada' é a ordem em que a fila chega (atrasadas e mais paradas primeiro). */
export function ordenarFila(linhas: Anomalia[], { campo, inverso }: Ordem): Anomalia[] {
  if (campo === 'parada') return inverso ? [...linhas].reverse() : linhas;
  const [chave, natural] = CHAVES[campo];
  const sentido = inverso ? -natural : natural;
  return [...linhas].sort((a, b) => {
    const x = chave(a);
    const y = chave(b);
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    return sentido * (typeof x === 'string' ? x.localeCompare(String(y), 'pt-BR', { sensitivity: 'base' }) : x - Number(y));
  });
}

/** O que costuma ser preenchido em cada etapa. Só orienta: nada é obrigatório. */
const CAMPOS: Partial<Record<EtapaAnomalia, CampoTexto[]>> = {
  aviso: ['ce'],
  ce_enviada: ['ra'],
  ra_recebida: ['ap'],
  ap_recebida: ['vencimento_titulo'],
};

/** Campos esperados até a etapa atual que continuam vazios. */
export function camposFaltando(etapa: EtapaAnomalia, form: Partial<Record<CampoTexto, string>>): CampoTexto[] {
  const ate = ETAPAS.indexOf(etapa as Etapa);
  if (ate < 0 || etapa === 'encerrada') return [];
  return ETAPAS.slice(0, ate + 1)
    .flatMap((e) => CAMPOS[e] ?? [])
    .filter((campo) => !form[campo]?.trim());
}
