import { useMemo, useState, type ReactNode } from 'react';
import { agruparPorDia, alvoDoArraste, diasDoMes, entregasPrevistas, mesVizinho, semAgendamento, type ItemAgenda } from '../../cargas/calendario';
import { mesDe, rotuloMes } from '../../filtros';
import { STATUS_LABEL, type Order } from '../../types';
import { patchDelivery } from '../../sync';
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
const DICA_ARRASTAR = 'cargas-dica-arrastar';
const TIPO_ARRASTE = 'application/x-hajan-entrega';

interface ItemProps {
  item: ItemAgenda;
  onOpenOrder: (id: string) => void;
  /** Entrega arrastada agora (null ao soltar); só os cards agendáveis têm arraste. */
  onArrastar: (item: ItemAgenda | null) => void;
  comData?: boolean;
}

function ItemDoCalendario({ item, onOpenOrder, onArrastar, comData }: ItemProps) {
  return (
    <button
      type="button"
      className={`cargas-item ${item.status}${item.agendavel ? ' arrastavel' : ''}`}
      onClick={() => onOpenOrder(item.orderId)}
      title={`Pedido ${item.orderNumber} · ${STATUS_LABEL[item.status]}`}
      draggable={item.agendavel}
      aria-describedby={item.agendavel ? DICA_ARRASTAR : undefined}
      onDragStart={(evento) => {
        evento.dataTransfer.setData(TIPO_ARRASTE, `${item.orderId}|${item.seq}`);
        evento.dataTransfer.effectAllowed = 'move';
        onArrastar(item);
      }}
      onDragEnd={() => onArrastar(null)}
    >
      <strong>
        {item.hora && <span className="cargas-item-hora">{item.hora}</span>} {item.cliente}
      </strong>
      {item.atrasado && <span className="cargas-selo atraso">chega depois do agendado</span>}
      {item.viaMaps && (
        <span className="cargas-selo maps" title="Previsão pelo Google Maps a partir da emissão da nota">
          Maps
        </span>
      )}
      {item.agendavel && !item.agendado && <span className="cargas-selo">agendar</span>}
      {item.agendado && !item.atrasado && <span className="cargas-selo ok">agendado</span>}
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
  const [arrastando, setArrastando] = useState<ItemAgenda | null>(null);
  const [diaAlvo, setDiaAlvo] = useState<string | null>(null);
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

  const soltarEm = (dia: string) => {
    const item = arrastando;
    setArrastando(null);
    setDiaAlvo(null);
    const alvo = item ? alvoDoArraste(item, dia) : null;
    const pedido = item ? carros.find((carro) => carro.id === item.orderId) : undefined;
    if (item && alvo && pedido) void patchDelivery(pedido, item.seq, { scheduledAt: alvo });
  };

  return (
    <div className="cargas-calendario">
      <span id={DICA_ARRASTAR} hidden>
        Arraste para outro dia ou abra o pedido para informar a data.
      </span>
      <section className="cargas-sem-agenda" aria-label="Sem agendamento">
        <h3>A agendar neste mês ({pendentes.length})</h3>
        {pendentes.length === 0 ? (
          <p className="hint">Nenhum cliente a agendar neste mês.</p>
        ) : (
          <div className="cargas-sem-agenda-lista">
            <ListaRecolhivel itens={pendentes} limite={LIMITE_FAIXA} aberta={faixaAberta} onAlternar={() => setFaixaAberta((aberta) => !aberta)}>
              {(visiveis) =>
                visiveis.map((item) => <ItemDoCalendario key={`${item.orderId}-${item.seq}`} item={item} onOpenOrder={onOpenOrder} onArrastar={setArrastando} comData />)
              }
            </ListaRecolhivel>
          </div>
        )}
      </section>

      <p className="hint">Cada cliente aparece no dia do agendamento ou, sem ele, no dia da previsão de chegada. Clientes com “agendar” podem ser arrastados para outro dia.</p>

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
          const classes = ['cargas-dia', mesDe(dia) === mes ? '' : 'fora', itens.length === 0 ? 'vazio' : '', dia === hoje ? 'hoje' : '', diaAlvo === dia ? 'alvo' : '']
            .filter(Boolean)
            .join(' ');
          return (
            <div
              key={dia}
              className={classes}
              onDragOver={(evento) => {
                if (!arrastando) return;
                evento.preventDefault();
                if (diaAlvo !== dia) setDiaAlvo(dia);
              }}
              onDragLeave={() => setDiaAlvo((atual) => (atual === dia ? null : atual))}
              onDrop={(evento) => {
                evento.preventDefault();
                soltarEm(dia);
              }}
            >
              <time dateTime={dia} className="cargas-dia-numero">
                {Number(dia.slice(8))}
                <span className="cargas-dia-mes"> {fmtDate(dia)}</span>
              </time>
              <ListaRecolhivel itens={itens} limite={LIMITE_POR_DIA} aberta={diasAbertos.has(dia)} onAlternar={() => alternarDia(dia)}>
                {(visiveis) => visiveis.map((item) => <ItemDoCalendario key={`${item.orderId}-${item.seq}`} item={item} onOpenOrder={onOpenOrder} onArrastar={setArrastando} />)}
              </ListaRecolhivel>
            </div>
          );
        })}
      </div>
    </div>
  );
}
