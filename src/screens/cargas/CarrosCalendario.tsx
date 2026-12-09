import { useMemo, useState, type ReactNode } from 'react';
import { agruparPorDia, diasDoMes, entregasPrevistas, mesVizinho, semAgendamento, type ItemAgenda } from '../../cargas/calendario';
import { mesDe, rotuloMes } from '../../filtros';
import { STATUS_LABEL, type Order } from '../../types';
import { fmtDate, todayISO } from '../../utils';

interface Props {
  carros: Order[];
  /** Mês (AAAA-MM) mostrado ao abrir. */
  mesInicial: string;
  onOpenOrder: (id: string) => void;
}

const DIAS_DA_SEMANA = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
/** Itens visíveis por dia antes do "+N mais": com muitos carros o dia não pode crescer sem fim. */
const LIMITE_POR_DIA = 4;
/** Itens visíveis na faixa "Sem agendamento" antes do "+N mais". */
const LIMITE_FAIXA = 8;

function ItemDoCalendario({ item, onOpenOrder, comData }: { item: ItemAgenda; onOpenOrder: (id: string) => void; comData?: boolean }) {
  return (
    <button
      type="button"
      className={`cargas-item ${item.status}`}
      onClick={() => onOpenOrder(item.orderId)}
      title={`Pedido ${item.orderNumber} · ${STATUS_LABEL[item.status]}`}
    >
      <strong>
        {item.hora && <span className="cargas-item-hora">{item.hora}</span>} {item.cliente}
      </strong>
      <span>
        Pedido {item.orderNumber} · {item.cidade}
        {comData && item.dia ? ` · entrega ${fmtDate(item.dia)}` : ` · ${STATUS_LABEL[item.status]}`}
      </span>
    </button>
  );
}

interface ListaRecolhivelProps {
  itens: ItemAgenda[];
  limite: number;
  aberta: boolean;
  onAlternar: () => void;
  children: (visiveis: ItemAgenda[]) => ReactNode;
}

/** Lista cortada em `limite` itens, com o botão que mostra o resto e volta a recolher. */
function ListaRecolhivel({ itens, limite, aberta, onAlternar, children }: ListaRecolhivelProps) {
  const excesso = itens.length - limite;
  const visiveis = aberta || excesso <= 0 ? itens : itens.slice(0, limite);
  return (
    <>
      {children(visiveis)}
      {excesso > 0 && (
        <button type="button" className="cargas-mais" aria-expanded={aberta} onClick={onAlternar}>
          {aberta ? 'Mostrar menos' : `+${excesso} mais`}
        </button>
      )}
    </>
  );
}

/** Entregas por cliente no dia da previsão de chegada, e a faixa de entregas de caixaria ainda sem agendamento. */
export function CarrosCalendario({ carros, mesInicial, onOpenOrder }: Props) {
  const [mes, setMes] = useState(mesInicial);
  const [diasAbertos, setDiasAbertos] = useState<ReadonlySet<string>>(new Set());
  const [faixaAberta, setFaixaAberta] = useState(false);
  const hoje = todayISO();

  const dias = useMemo(() => diasDoMes(mes), [mes]);
  const porDia = useMemo(() => agruparPorDia(entregasPrevistas(carros)), [carros]);
  const pendentes = useMemo(() => semAgendamento(carros, { de: dias[0], ate: dias[dias.length - 1] }), [carros, dias]);

  const alternarDia = (dia: string) =>
    setDiasAbertos((atual) => {
      const proximo = new Set(atual);
      if (proximo.has(dia)) proximo.delete(dia);
      else proximo.add(dia);
      return proximo;
    });

  return (
    <div className="cargas-calendario">
      <section className="cargas-sem-agenda" aria-label="Sem agendamento">
        <h3>Sem agendamento neste mês ({pendentes.length})</h3>
        {pendentes.length === 0 ? (
          <p className="hint">Nenhuma entrega de caixaria sem agendamento neste mês.</p>
        ) : (
          <div className="cargas-sem-agenda-lista">
            <ListaRecolhivel itens={pendentes} limite={LIMITE_FAIXA} aberta={faixaAberta} onAlternar={() => setFaixaAberta((aberta) => !aberta)}>
              {(visiveis) =>
                visiveis.map((item) => <ItemDoCalendario key={`${item.orderId}-${item.seq}`} item={item} onOpenOrder={onOpenOrder} comData />)
              }
            </ListaRecolhivel>
          </div>
        )}
      </section>

      <p className="hint">Cada cliente aparece no dia da previsão de chegada, com a hora; sem previsão, no dia do agendamento.</p>

      <div className="cargas-mes-nav">
        <button type="button" className="btn small ghost" aria-label="Mês anterior" onClick={() => setMes(mesVizinho(mes, -1))}>
          ‹
        </button>
        <strong aria-live="polite">{rotuloMes(mes)}</strong>
        <button type="button" className="btn small ghost" aria-label="Próximo mês" onClick={() => setMes(mesVizinho(mes, 1))}>
          ›
        </button>
        <button type="button" className="btn small ghost" onClick={() => setMes(mesDe(hoje) ?? mes)}>
          Hoje
        </button>
      </div>

      <div className="cargas-grade">
        {DIAS_DA_SEMANA.map((nome) => (
          <div key={nome} className="cargas-grade-cabecalho" aria-hidden="true">
            {nome}
          </div>
        ))}
        {dias.map((dia) => {
          const itens = porDia.get(dia) ?? [];
          const classes = ['cargas-dia', mesDe(dia) === mes ? '' : 'fora', itens.length === 0 ? 'vazio' : '', dia === hoje ? 'hoje' : '']
            .filter(Boolean)
            .join(' ');
          return (
            <div key={dia} className={classes}>
              <time dateTime={dia} className="cargas-dia-numero">
                {Number(dia.slice(8))}
                <span className="cargas-dia-mes"> {fmtDate(dia)}</span>
              </time>
              <ListaRecolhivel itens={itens} limite={LIMITE_POR_DIA} aberta={diasAbertos.has(dia)} onAlternar={() => alternarDia(dia)}>
                {(visiveis) => visiveis.map((item) => <ItemDoCalendario key={`${item.orderId}-${item.seq}`} item={item} onOpenOrder={onOpenOrder} />)}
              </ListaRecolhivel>
            </div>
          );
        })}
      </div>
    </div>
  );
}
