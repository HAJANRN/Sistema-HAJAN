import { TIPO_ARRASTE } from './PainelDoDia';
import { resumoDoDia, rotuloDoDia, type ItemAgenda } from '../../cargas/calendario';

const DIAS_DA_SEMANA = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

interface Props {
  dias: string[];
  /** Mês mostrado (AAAA-MM): dias de outros meses aparecem apagados. */
  mes: string;
  hoje: string;
  porDia: Map<string, ItemAgenda[]>;
  selecionado: string;
  /** Há uma entrega sendo arrastada: as células aceitam soltar. */
  arrastando: boolean;
  diaAlvo: string | null;
  onSelecionar: (dia: string) => void;
  onAlvo: (dia: string | null) => void;
  onSoltar: (dia: string) => void;
}

const plural = (n: number, singular: string, varios: string) => `${n} ${n === 1 ? singular : varios}`;

function descricaoDoDia(dia: string, itens: ItemAgenda[]): string {
  const resumo = resumoDoDia(itens);
  const partes = [rotuloDoDia(dia), resumo.total === 0 ? 'sem entregas' : plural(resumo.total, 'entrega', 'entregas')];
  if (resumo.aAgendar > 0) partes.push(`${plural(resumo.aAgendar, 'precisa', 'precisam')} de data`);
  if (resumo.atrasadas > 0) partes.push(`${plural(resumo.atrasadas, 'chega', 'chegam')} depois do agendado`);
  return partes.join(', ');
}

/** O mês em volume: cada dia mostra o total de entregas, a barra das concluídas e, só quando existe, o que exige ação. */
export function CalendarioMes({ dias, mes, hoje, porDia, selecionado, arrastando, diaAlvo, onSelecionar, onAlvo, onSoltar }: Props) {
  return (
    <div className="cargas-grade">
      {DIAS_DA_SEMANA.map((nome) => (
        <div key={nome} className="cargas-grade-cabecalho" aria-hidden="true">
          {nome}
        </div>
      ))}
      {dias.map((dia) => {
        const itens = porDia.get(dia) ?? [];
        const resumo = resumoDoDia(itens);
        const diaDaSemana = new Date(`${dia}T12:00:00`).getDay();
        const classes = [
          'cargas-dia',
          dia.slice(0, 7) === mes ? '' : 'fora',
          resumo.total === 0 ? 'vazio' : '',
          diaDaSemana === 0 || diaDaSemana === 6 ? 'fim-de-semana' : '',
          dia === hoje ? 'hoje' : '',
          dia === selecionado ? 'selecionado' : '',
          diaAlvo === dia ? 'alvo' : '',
        ]
          .filter(Boolean)
          .join(' ');
        return (
          <button
            key={dia}
            type="button"
            className={classes}
            aria-pressed={dia === selecionado}
            aria-label={descricaoDoDia(dia, itens)}
            onClick={() => onSelecionar(dia)}
            onDragOver={(evento) => {
              if (!arrastando || !evento.dataTransfer.types.includes(TIPO_ARRASTE)) return;
              evento.preventDefault();
              if (diaAlvo !== dia) onAlvo(dia);
            }}
            onDragLeave={() => {
              if (diaAlvo === dia) onAlvo(null);
            }}
            onDrop={(evento) => {
              if (!evento.dataTransfer.types.includes(TIPO_ARRASTE)) return;
              evento.preventDefault();
              onSoltar(dia);
            }}
          >
            <span className="cargas-dia-numero">{Number(dia.slice(8))}</span>
            {resumo.total > 0 && <span className="cargas-dia-total">{resumo.total}</span>}
            {resumo.total > 0 && (
              <span className="cargas-barra" aria-hidden="true">
                <span style={{ width: `${Math.round((resumo.concluidas / resumo.total) * 100)}%` }} />
              </span>
            )}
            {(resumo.aAgendar > 0 || resumo.atrasadas > 0) && (
              <span className="cargas-pontos" aria-hidden="true">
                {resumo.aAgendar > 0 && (
                  <span>
                    <i className="cargas-ponto agendar" />
                    {resumo.aAgendar}
                  </span>
                )}
                {resumo.atrasadas > 0 && (
                  <span>
                    <i className="cargas-ponto atraso" />
                    {resumo.atrasadas}
                  </span>
                )}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
