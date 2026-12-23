import type { Periodo } from '../../cargas/filtrarCarros';
import type { Situacao } from '../../cargas/visoes';
import type { OrderType } from '../../types';
import { fmtDate, fmtFullDate, mondayOf, shiftISO, todayISO } from '../../utils';

export interface EstadoFiltros {
  tipo: OrderType | 'todos';
  situacao: Situacao | 'todas';
  pesquisa: string;
  periodo: Periodo;
}

interface Props {
  filtro: EstadoFiltros;
  onChange: (parcial: Partial<EstadoFiltros>) => void;
  date: string;
  onDateChange: (iso: string) => void;
}

const PERIODOS: { id: Periodo; rotulo: string }[] = [
  { id: 'dia', rotulo: 'Dia' },
  { id: 'semana', rotulo: 'Semana' },
  { id: 'tudo', rotulo: 'Tudo' },
];

function rotuloDoPeriodo(periodo: Periodo, date: string): string {
  if (periodo === 'dia') return fmtFullDate(date);
  if (periodo === 'semana') {
    const segunda = mondayOf(date);
    return `${fmtDate(segunda)} a ${fmtDate(shiftISO(segunda, 6))}`;
  }
  return 'Todos os dias';
}

/** Período (Dia, Semana ou Tudo) da lista e do quadro; o calendário navega por mês. */
export function FiltrosVisoes({ filtro, onChange, date, onDateChange }: Props) {
  const passo = filtro.periodo === 'dia' ? 1 : 7;

  return (
    <div className="cargas-filtros">
      <div className="cargas-periodo">
        <div className="segmented" role="group" aria-label="Período">
          {PERIODOS.map(({ id, rotulo }) => (
            <button
              key={id}
              type="button"
              className={filtro.periodo === id ? 'active' : ''}
              aria-pressed={filtro.periodo === id}
              onClick={() => onChange({ periodo: id })}
            >
              {rotulo}
            </button>
          ))}
        </div>
        {filtro.periodo !== 'tudo' && (
          <div className="cargas-periodo-nav">
            <button type="button" className="btn small ghost" aria-label="Período anterior" onClick={() => onDateChange(shiftISO(date, -passo))}>
              ‹
            </button>
            <strong aria-live="polite">{rotuloDoPeriodo(filtro.periodo, date)}</strong>
            <button type="button" className="btn small ghost" aria-label="Próximo período" onClick={() => onDateChange(shiftISO(date, passo))}>
              ›
            </button>
            <button type="button" className="btn small ghost" onClick={() => onDateChange(todayISO())}>
              Hoje
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
