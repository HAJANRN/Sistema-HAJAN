import { TIPOS, type Anomalia, type EtapaAnomalia, type TipoAnomalia } from './regras';

export const ROTULO_ETAPA: Record<EtapaAnomalia, string> = {
  aviso: 'Aviso',
  ce_enviada: 'CE enviada',
  ra_recebida: 'RA recebida',
  ap_recebida: 'AP recebida',
  desconto_solicitado: 'Desconto solicitado',
  boleto_enviado: 'Boleto corrigido enviado',
  encerrada: 'Encerrada',
  cancelada: 'Cancelada',
};

export const rotuloTipo = (tipo: TipoAnomalia): string => TIPOS.find((t) => t.valor === tipo)?.rotulo ?? tipo;

/** Só etapas em andamento têm "dias parada" e alerta; encerrada e cancelada ficam de fora. */
export const emAndamento = (a: Pick<Anomalia, 'etapa'>): boolean => a.etapa !== 'encerrada' && a.etapa !== 'cancelada';

export const dataHoraBr = (iso: string | undefined): string => {
  if (!iso) return '';
  const data = new Date(iso);
  return Number.isNaN(data.getTime()) ? iso : data.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
};
