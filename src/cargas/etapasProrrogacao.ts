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
}

type Registro = Pick<Prorrogacao, 'etapa' | 'situacao' | 'criadaEm' | 'respondidaEm'>;

const maisNova = (datas: Array<string | null>) => datas.filter((d): d is string => Boolean(d)).sort().at(-1) ?? null;

export function etapasDaProrrogacao(registros: Registro[], selo: EstadoSelo | null, tipo: string): Etapa[] {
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
  const ultimaFeita = passos.map((p) => p.feita).lastIndexOf(true);
  // pendente sem nenhum registro veio da carga antiga: só falta concluir
  const antiga = selo === 'pendente' && ultimaFeita === -1;
  const atual = antiga ? passos.length - 1 : ultimaFeita + 1;

  return passos.map(({ id, titulo, feita, quando }, i) => ({
    id,
    titulo,
    quando,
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
