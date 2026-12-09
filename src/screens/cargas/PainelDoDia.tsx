import { agruparPorDia, resumoDoDia, rotuloDoDia, type ItemAgenda } from '../../cargas/calendario';
import { STATUS_LABEL } from '../../types';

export type AbaDoPainel = 'dia' | 'agendar';

const TIPO_ARRASTE = 'application/x-hajan-entrega';
const DICA_ARRASTAR = 'cargas-dica-arrastar';
export const ID_DO_PAINEL = 'cargas-painel';

interface Props {
  dia: string;
  itensDoDia: ItemAgenda[];
  /** Clientes que ainda precisam de data neste mês. */
  pendentes: ItemAgenda[];
  aba: AbaDoPainel;
  onAba: (aba: AbaDoPainel) => void;
  onOpenOrder: (id: string) => void;
  /** Entrega arrastada agora (null ao soltar); só as linhas agendáveis têm arraste. */
  onArrastar: (item: ItemAgenda | null) => void;
}

interface LinhaProps {
  item: ItemAgenda;
  onOpenOrder: (id: string) => void;
  onArrastar: Props['onArrastar'];
  /** Na lista "A agendar" todas as linhas precisam de data: sem hora e sem etiqueta repetida. */
  naLista?: boolean;
}

function LinhaDeEntrega({ item, onOpenOrder, onArrastar, naLista }: LinhaProps) {
  const precisaDeData = item.agendavel && !item.agendado && !naLista;
  const origem = item.viaMaps ? 'Previsão pelo tempo de rota, a partir da emissão da nota' : 'Previsão por distância';
  return (
    <li>
      <button
        type="button"
        className={`cargas-linha${item.agendavel ? ' arrastavel' : ''}${naLista ? ' sem-hora' : ''}`}
        onClick={() => onOpenOrder(item.orderId)}
        draggable={item.agendavel}
        aria-describedby={item.agendavel ? DICA_ARRASTAR : undefined}
        title={item.agendavel ? 'Abrir o pedido (ou arraste para outro dia)' : 'Abrir o pedido'}
        onDragStart={(evento) => {
          evento.dataTransfer.setData(TIPO_ARRASTE, `${item.orderId}|${item.seq}`);
          evento.dataTransfer.effectAllowed = 'move';
          onArrastar(item);
        }}
        onDragEnd={() => onArrastar(null)}
      >
        {!naLista && (
          <span className="cargas-linha-hora" title={item.hora ? origem : undefined}>
            {item.hora ?? '—'}
          </span>
        )}
        <span>
          <span className="cargas-linha-nome">{item.cliente}</span>
          <span className="cargas-linha-detalhe">
            {item.cidade} · Pedido {item.orderNumber}
          </span>
        </span>
        <span className="cargas-linha-estado">
          <i className={`cargas-ponto ${item.status}`} />
          {STATUS_LABEL[item.status]}
        </span>
        {(precisaDeData || item.atrasado) && (
          <span className="cargas-linha-aviso">
            {precisaDeData && <span className="cargas-aviso">Precisa de data</span>}
            {item.atrasado && <span className="cargas-aviso atraso">Chega depois do agendado</span>}
          </span>
        )}
      </button>
    </li>
  );
}

function ResumoEscrito({ itens }: { itens: ItemAgenda[] }) {
  const { total, concluidas, aAgendar } = resumoDoDia(itens);
  const partes = [`${total} ${total === 1 ? 'entrega' : 'entregas'}`];
  if (concluidas > 0) partes.push(`${concluidas} ${concluidas === 1 ? 'concluída' : 'concluídas'}`);
  if (aAgendar > 0) partes.push(`${aAgendar} ${aAgendar === 1 ? 'precisa' : 'precisam'} de data`);
  return <p className="cargas-painel-resumo">{partes.join(' · ')}</p>;
}

/** Painel ao lado do mês: as entregas do dia escolhido e a lista de clientes que precisam de data. */
export function PainelDoDia({ dia, itensDoDia, pendentes, aba, onAba, onOpenOrder, onArrastar }: Props) {
  const gruposDePendentes = [...agruparPorDia(pendentes).entries()].sort(([a], [b]) => (a < b ? -1 : 1));
  return (
    <aside id={ID_DO_PAINEL} className="cargas-painel" aria-label="Detalhe do calendário">
      <span id={DICA_ARRASTAR} hidden>
        Arraste para outro dia do calendário ou abra o pedido para informar a data.
      </span>
      <div className="cargas-abas" role="tablist">
        <button type="button" role="tab" className="cargas-aba" aria-selected={aba === 'dia'} onClick={() => onAba('dia')}>
          Dia
        </button>
        <button type="button" role="tab" className="cargas-aba" aria-selected={aba === 'agendar'} onClick={() => onAba('agendar')}>
          A agendar ({pendentes.length})
        </button>
      </div>

      {aba === 'dia' ? (
        <>
          <h3>{rotuloDoDia(dia)}</h3>
          {itensDoDia.length === 0 ? (
            <p className="cargas-painel-resumo">Nenhuma entrega prevista neste dia.</p>
          ) : (
            <>
              <ResumoEscrito itens={itensDoDia} />
              <ul className="cargas-linhas">
                {itensDoDia.map((item) => (
                  <LinhaDeEntrega key={`${item.orderId}-${item.seq}`} item={item} onOpenOrder={onOpenOrder} onArrastar={onArrastar} />
                ))}
              </ul>
            </>
          )}
        </>
      ) : (
        <>
          <p className="cargas-painel-resumo">
            {pendentes.length === 0 ? 'Nenhum cliente precisa de data neste mês.' : 'Arraste um cliente para o dia em que ele vai receber.'}
          </p>
          {gruposDePendentes.map(([diaDoPedido, itens]) => (
            <section key={diaDoPedido}>
              <h4 className="cargas-grupo-titulo">Entrega prevista: {rotuloDoDia(diaDoPedido)}</h4>
              <ul className="cargas-linhas">
                {itens.map((item) => (
                  <LinhaDeEntrega key={`${item.orderId}-${item.seq}`} item={item} onOpenOrder={onOpenOrder} onArrastar={onArrastar} naLista />
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </aside>
  );
}
