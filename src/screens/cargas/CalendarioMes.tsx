import { resumoDoDia, rotuloDoDia, type ItemAgenda } from '../../cargas/calendario';
import { STATUS_LABEL } from '../../types';
import { TIPO_ARRASTE } from './PainelDoDia';

const DIAS_DA_SEMANA = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
/** Clientes escritos dentro do dia; o resto aparece no painel, e o dia diz quantos faltam. */
const CLIENTES_POR_DIA = 4;

interface Props {
  dias: string[];
  /** Mês mostrado (AAAA-MM): dias de outros meses aparecem apagados. */
  mes: string;
  hoje: string;
  porDia: Map<string, ItemAgenda[]>;
  selecionado: string;
  /** Entrega sendo arrastada agora: as células aceitam soltar. */
  arrastando: ItemAgenda | null;
  diaAlvo: string | null;
  onSelecionar: (dia: string) => void;
  onAbrirPedido: (id: string) => void;
  onArrastar: (item: ItemAgenda | null) => void;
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

function Cliente({ item, onAbrirPedido, onArrastar }: { item: ItemAgenda; onAbrirPedido: Props['onAbrirPedido']; onArrastar: Props['onArrastar'] }) {
  const precisaDeData = item.agendavel && !item.agendado;
  const marca = item.atrasado ? ' atraso' : precisaDeData ? ' agendar' : '';
  const dica = [`${item.hora ? `${item.hora} · ` : ''}${item.cliente} · ${item.cidade}`, `Pedido ${item.orderNumber} · ${STATUS_LABEL[item.status]}`, item.movel ? 'Arraste para outro dia para mudar a data' : '']
    .filter(Boolean)
    .join('\n');
  return (
    <button
      type="button"
      className={`cargas-cliente${marca}${item.movel ? ' arrastavel' : ''}`}
      title={dica}
      draggable={item.movel}
      onClick={() => onAbrirPedido(item.orderId)}
      onDragStart={(evento) => {
        evento.dataTransfer.setData(TIPO_ARRASTE, `${item.orderId}|${item.seq}`);
        evento.dataTransfer.effectAllowed = 'move';
        onArrastar(item);
      }}
      onDragEnd={() => onArrastar(null)}
    >
      <i className={`cargas-ponto ${item.status}`} aria-hidden="true" />
      <span className="cargas-cliente-nome">{item.cliente}</span>
    </button>
  );
}

/** O mês: cada dia escreve os nomes dos clientes, mostra o total e a barra das entregas concluídas; os clientes podem ser arrastados de um dia para outro. */
export function CalendarioMes({ dias, mes, hoje, porDia, selecionado, arrastando, diaAlvo, onSelecionar, onAbrirPedido, onArrastar, onAlvo, onSoltar }: Props) {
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
        const restantes = itens.length - CLIENTES_POR_DIA;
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
          <div
            key={dia}
            className={classes}
            onDragOver={(evento) => {
              if (!arrastando || !evento.dataTransfer.types.includes(TIPO_ARRASTE)) return;
              evento.preventDefault();
              if (diaAlvo !== dia) onAlvo(dia);
            }}
            onDragLeave={(evento) => {
              if (diaAlvo === dia && !evento.currentTarget.contains(evento.relatedTarget as Node | null)) onAlvo(null);
            }}
            onDrop={(evento) => {
              if (!evento.dataTransfer.types.includes(TIPO_ARRASTE)) return;
              evento.preventDefault();
              onSoltar(dia);
            }}
          >
            <button type="button" className="cargas-dia-topo" aria-pressed={dia === selecionado} aria-label={descricaoDoDia(dia, itens)} onClick={() => onSelecionar(dia)}>
              <span className="cargas-dia-numero">{Number(dia.slice(8))}</span>
              {resumo.total > 0 && <span className="cargas-dia-total">
                  {resumo.total}
                  <span className="cargas-dia-total-texto"> {resumo.total === 1 ? 'entrega' : 'entregas'}</span>
                </span>}
              {(resumo.aAgendar > 0 || resumo.atrasadas > 0) && (
                <span className="cargas-alertas" aria-hidden="true">
                  {resumo.aAgendar > 0 && <i className="cargas-marca agendar" />}
                  {resumo.atrasadas > 0 && <i className="cargas-marca atraso" />}
                </span>
              )}
            </button>
            <div className="cargas-clientes">
              {itens.slice(0, CLIENTES_POR_DIA).map((item) => (
                <Cliente key={`${item.orderId}-${item.seq}`} item={item} onAbrirPedido={onAbrirPedido} onArrastar={onArrastar} />
              ))}
              {restantes > 0 && (
                <button type="button" className="cargas-mais-dia" onClick={() => onSelecionar(dia)}>
                  + {plural(restantes, 'cliente', 'clientes')}
                </button>
              )}
            </div>
            {resumo.total > 0 && (
              <span className="cargas-barra" aria-hidden="true">
                <span style={{ width: `${Math.round((resumo.concluidas / resumo.total) * 100)}%` }} />
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
