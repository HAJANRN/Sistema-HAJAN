import type { FichaForm } from './formulario.ts';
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

/** O que costuma ser preenchido em cada etapa. Só orienta: nada é obrigatório. */
const CAMPOS: Partial<Record<EtapaAnomalia, (keyof FichaForm)[]>> = {
  aviso: ['ce', 'valor_pedido', 'vencimento_titulo'],
  ce_enviada: ['ra'],
  ra_recebida: ['ap', 'valor_aprovado'],
};

/** Campos esperados até a etapa atual que continuam vazios. */
export function camposFaltando(etapa: EtapaAnomalia, form: Partial<Record<keyof FichaForm, string>>): (keyof FichaForm)[] {
  const ate = ETAPAS.indexOf(etapa as Etapa);
  if (ate < 0 || etapa === 'encerrada') return [];
  return ETAPAS.slice(0, ate + 1)
    .flatMap((e) => CAMPOS[e] ?? [])
    .filter((campo) => !form[campo]?.trim());
}
