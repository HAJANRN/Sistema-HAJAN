/** As quatro etapas da prorrogação de um pedido, a partir dos registros do sistema e do selo. */
import type { Prorrogacao } from '../types';
import type { EstadoSelo } from './selosProrrogacao';

export type IdEtapa = 'email' | 'resposta' | 'chamado' | 'concluida';
/** sem-registro: ficou para trás sem o sistema ter anotado (casos antigos ou feitos por fora). */
export type EstadoEtapa = 'feita' | 'atual' | 'futura' | 'sem-registro';

export interface Etapa {
  id: IdEtapa;
  titulo: string;
  estado: EstadoEtapa;
  quando: string | null;
  /** Preenchido quando quem diz que está feita é a marca à mão. */
  por: string | null;
}

export interface Marca {
  feitas: number;
  em: string;
  por: string;
}

type Registro = Pick<Prorrogacao, 'etapa' | 'situacao' | 'criadaEm' | 'respondidaEm'>;

const maisNova = (datas: Array<string | null>) => datas.filter((d): d is string => Boolean(d)).sort().at(-1) ?? null;

export function etapasDaProrrogacao(registros: Registro[], selo: EstadoSelo | null, tipo: string, marca: Marca | null = null): Etapa[] {
  const validos = registros.filter((r) => r.situacao !== 'cancelada');
  const emails = validos.filter((r) => r.etapa === 'pedido');
  const chamados = validos.filter((r) => r.etapa === 'chamado');
  const respondidos = emails.filter((r) => r.situacao === 'respondida');

  const passos: Array<{ id: IdEtapa; titulo: string; feita: boolean; quando: string | null }> = [
    { id: 'email', titulo: tipo === 'CHQ' ? 'E-mail de prorrogação' : 'E-mail de atraso', feita: emails.length > 0, quando: maisNova(emails.map((r) => r.criadaEm)) },
    { id: 'resposta', titulo: 'Resposta recebida', feita: respondidos.length > 0, quando: maisNova(respondidos.map((r) => r.respondidaEm)) },
    { id: 'chamado', titulo: 'Chamado aberto', feita: chamados.length > 0, quando: maisNova(chamados.map((r) => r.criadaEm)) },
    { id: 'concluida', titulo: 'Prorrogação concluída', feita: selo === 'prorrogado', quando: null },
  ];
  // a marca à mão vale sobre os registros anteriores a ela; o que veio depois volta a contar
  const marcados = passos.map((p, i) => {
    const depois = Boolean(marca && p.quando && p.quando > marca.em);
    if (!marca || p.id === 'concluida' || depois) return { ...p, por: null };
    const feita = i < marca.feitas;
    return { ...p, feita, quando: feita ? p.quando : null, por: feita ? marca.por : null };
  });
  const ultimaFeita = marcados.map((p) => p.feita).lastIndexOf(true);
  // pendente sem nenhum registro veio da carga antiga: só falta concluir
  const antiga = !marca && selo === 'pendente' && ultimaFeita === -1;
  const atual = antiga ? passos.length - 1 : ultimaFeita + 1;

  return marcados.map(({ id, titulo, feita, quando, por }, i) => ({
    id,
    titulo,
    quando,
    por,
    estado: feita ? 'feita' : i === atual ? 'atual' : i < atual ? 'sem-registro' : 'futura',
  }));
}

export function resumoDasEtapas(etapas: Etapa[]): string {
  if (etapas.at(-1)?.estado === 'feita') return 'Prorrogação concluída';
  const atual = etapas.find((e) => e.estado === 'atual');
  if (!atual || etapas[0].estado === 'atual') return 'Prorrogação · não iniciada';
  const feitas = etapas.filter((e) => e.estado === 'feita').length;
  return `Prorrogação · ${feitas} de ${etapas.length} · próximo: ${atual.titulo.toLowerCase()}`;
}

/** Com mais de uma prorrogação no pedido, o botão diz quantas são e quantas já acabaram. */
export function resumoDasLinhas(linhas: Etapa[][]): string {
  if (linhas.length < 2) return resumoDasEtapas(linhas[0]);
  const prontas = linhas.filter((etapas) => etapas.at(-1)?.estado === 'feita').length;
  return `Prorrogações · ${linhas.length}, ${prontas} concluída${prontas === 1 ? '' : 's'}`;
}

/** Etapa não feita: marca até ela. Já feita: volta para ela (desmarca dela em diante). */
export const feitasAoClicar = (etapas: Etapa[], indice: number): number =>
  etapas[indice].estado === 'feita' ? indice : indice + 1;
