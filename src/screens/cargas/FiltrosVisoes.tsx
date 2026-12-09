import type { ChangeEvent } from 'react';
import type { Periodo } from '../../cargas/filtrarCarros';
import { SITUACAO_LABEL, SITUACOES, type Situacao } from '../../cargas/visoes';
import { TYPE_LABEL, TYPE_ORDER, type OrderType } from '../../types';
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
  /** Situação e período não valem no calendário, que navega por mês. */
  comPeriodoESituacao: boolean;
  date: string;
  onDateChange: (iso: string) => void;
}

const TIPOS = (Object.keys(TYPE_ORDER) as OrderType[]).sort((a, b) => TYPE_ORDER[a] - TYPE_ORDER[b]);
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

/** Filtros das visões de cargas: tipo, pesquisa e, na lista e no quadro, situação e período. */
export function FiltrosVisoes({ filtro, onChange, comPeriodoESituacao, date, onDateChange }: Props) {
  const passo = filtro.periodo === 'dia' ? 1 : 7;
  const escolherSituacao = (e: ChangeEvent<HTMLSelectElement>) => onChange({ situacao: e.target.value as Situacao | 'todas' });

  return (
    <div className="cargas-filtros">
      <div className="anomalia-abas" role="group" aria-label="Tipo de pedido">
        {(['todos', ...TIPOS] as const).map((tipo) => (
          <button
            key={tipo}
            type="button"
            className={`btn small${filtro.tipo === tipo ? '' : ' ghost'}`}
            aria-pressed={filtro.tipo === tipo}
            onClick={() => onChange({ tipo })}
          >
            {tipo === 'todos' ? 'Todos' : TYPE_LABEL[tipo]}
          </button>
        ))}
      </div>

      <label className="cargas-filtro-campo">
        <span>Buscar</span>
        <input
          type="search"
          value={filtro.pesquisa}
          onChange={(e) => onChange({ pesquisa: e.target.value })}
          placeholder="cliente, cidade, rota, placa ou número"
        />
      </label>

      {comPeriodoESituacao && (
        <>
          <label className="cargas-filtro-campo">
            <span>Situação</span>
            <select value={filtro.situacao} onChange={escolherSituacao}>
              <option value="todas">Todas</option>
              {SITUACOES.map((situacao) => (
                <option key={situacao} value={situacao}>
                  {SITUACAO_LABEL[situacao]}
                </option>
              ))}
            </select>
          </label>

          <div className="cargas-periodo">
            <div className="anomalia-abas" role="group" aria-label="Período">
              {PERIODOS.map(({ id, rotulo }) => (
                <button
                  key={id}
                  type="button"
                  className={`btn small${filtro.periodo === id ? '' : ' ghost'}`}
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
        </>
      )}
    </div>
  );
}
