import { useMemo, useState } from 'react';
import { filtrarCarros } from '../../cargas/filtrarCarros';
import { useCarros } from '../../cargas/useCarros';
import type { OrderType } from '../../types';
import { ImportarDevolucoes } from '../SeloProrrogacao';
import { CarrosCalendario } from './CarrosCalendario';
import { CarrosLista } from './CarrosLista';
import { CarrosQuadro } from './CarrosQuadro';
import { FiltrosVisoes, type EstadoFiltros } from './FiltrosVisoes';
import '../../anomalias.css';
import '../../cargas.css';

export type VisaoCargas = 'lista' | 'quadro' | 'calendario';

interface Props {
  visao: VisaoCargas;
  date: string;
  onDateChange: (iso: string) => void;
  onOpenOrder: (id: string) => void;
}

const TIPO_KEY = 'cargas-visoes-tipo';
const TIPOS_VALIDOS: ReadonlyArray<string> = ['todos', 'CXS', 'PCS', 'CHQ', 'SPG'];

/** Caixaria é o padrão; o tipo escolhido é lembrado entre visitas. */
function lerTipo(): OrderType | 'todos' {
  const salvo = localStorage.getItem(TIPO_KEY);
  return salvo && TIPOS_VALIDOS.includes(salvo) ? (salvo as OrderType | 'todos') : 'CXS';
}

/** Contêiner das visões novas de cargas: filtros compartilhados e a visão escolhida. */
export function CargasVisoes({ visao, date, onDateChange, onOpenOrder }: Props) {
  const [filtro, setFiltro] = useState<EstadoFiltros>(() => ({
    tipo: lerTipo(),
    situacao: 'todas',
    pesquisa: '',
    periodo: 'semana',
  }));
  const pedidos = useCarros();
  const noCalendario = visao === 'calendario';

  const carros = useMemo(
    () =>
      filtrarCarros(pedidos ?? [], {
        ...filtro,
        situacao: noCalendario ? 'todas' : filtro.situacao,
        periodo: noCalendario ? 'tudo' : filtro.periodo,
        data: date,
      }),
    [pedidos, filtro, noCalendario, date],
  );

  const mudarFiltro = (parcial: Partial<EstadoFiltros>) => {
    if (parcial.tipo) localStorage.setItem(TIPO_KEY, parcial.tipo);
    setFiltro((atual) => ({ ...atual, ...parcial }));
  };

  return (
    <section className="cargas-visoes cargas-tela" aria-label="Cargas">
      <FiltrosVisoes filtro={filtro} onChange={mudarFiltro} comPeriodoESituacao={!noCalendario} date={date} onDateChange={onDateChange} />
      <ImportarDevolucoes />
      {pedidos === undefined && <p className="hint">Carregando…</p>}
      {pedidos !== undefined && visao === 'lista' && <CarrosLista carros={carros} onOpenOrder={onOpenOrder} />}
      {pedidos !== undefined && visao === 'quadro' && <CarrosQuadro carros={carros} onOpenOrder={onOpenOrder} />}
      {pedidos !== undefined && visao === 'calendario' && (
        <CarrosCalendario carros={carros} mesInicial={date.slice(0, 7)} onOpenOrder={onOpenOrder} />
      )}
    </section>
  );
}
