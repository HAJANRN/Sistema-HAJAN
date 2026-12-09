import { useMemo, useState } from 'react';
import { agruparPorDia, alvoDoArraste, diaInicial, diasDoMes, entregasPrevistas, mesVizinho, semAgendamento, type ItemAgenda } from '../../cargas/calendario';
import { mesDe, rotuloMes } from '../../filtros';
import { patchDelivery } from '../../sync';
import type { Order } from '../../types';
import { todayISO } from '../../utils';
import { CalendarioMes } from './CalendarioMes';
import { ID_DO_PAINEL, PainelDoDia, type AbaDoPainel } from './PainelDoDia';

/** Abaixo disto o painel fica embaixo da grade e precisa entrar na tela ao escolher um dia. */
const LARGURA_PAINEL_EMBAIXO = '(max-width: 1100px)';

function mostrarPainel() {
  if (!window.matchMedia(LARGURA_PAINEL_EMBAIXO).matches) return;
  const reduzido = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.getElementById(ID_DO_PAINEL)?.scrollIntoView({ behavior: reduzido ? 'auto' : 'smooth', block: 'start' });
}

interface Props {
  carros: Order[];
  /** Mês (AAAA-MM) mostrado ao abrir. */
  mesInicial: string;
  onOpenOrder: (id: string) => void;
}

/** Calendário de cargas: o mês em volume, o painel do dia escolhido e a lista de clientes que precisam de data. */
export function CarrosCalendario({ carros, mesInicial, onOpenOrder }: Props) {
  const hoje = todayISO();
  const porDia = useMemo(() => agruparPorDia(entregasPrevistas(carros)), [carros]);
  const [mes, setMes] = useState(mesInicial);
  const [selecionado, setSelecionado] = useState(() => diaInicial(mesInicial, hoje, porDia));
  const [aba, setAba] = useState<AbaDoPainel>('dia');
  const [arrastando, setArrastando] = useState<ItemAgenda | null>(null);
  const [diaAlvo, setDiaAlvo] = useState<string | null>(null);

  const dias = useMemo(() => diasDoMes(mes), [mes]);
  const pendentes = useMemo(() => semAgendamento(carros, { de: dias[0], ate: dias[dias.length - 1] }), [carros, dias]);

  const irParaMes = (novoMes: string) => {
    setMes(novoMes);
    setSelecionado(diaInicial(novoMes, hoje, porDia));
  };

  const soltarEm = (dia: string) => {
    const item = arrastando;
    setArrastando(null);
    setDiaAlvo(null);
    const alvo = item ? alvoDoArraste(item, dia) : null;
    const pedido = item ? carros.find((carro) => carro.id === item.orderId) : undefined;
    if (item && alvo && pedido) {
      void patchDelivery(pedido, item.seq, { scheduledAt: alvo });
      setSelecionado(alvo);
    }
  };

  return (
    <div className="cargas-calendario">
      <div className="cargas-mes-nav">
        <button type="button" className="btn small ghost" aria-label="Mês anterior" onClick={() => irParaMes(mesVizinho(mes, -1))}>
          ‹
        </button>
        <strong aria-live="polite">{rotuloMes(mes)}</strong>
        <button type="button" className="btn small ghost" aria-label="Próximo mês" onClick={() => irParaMes(mesVizinho(mes, 1))}>
          ›
        </button>
        <button type="button" className="btn small ghost" onClick={() => irParaMes(mesDe(hoje) ?? mes)}>
          Hoje
        </button>
      </div>

      <p className="cargas-legenda">
        <span>Cada quadrado é um dia: o número mostra as entregas previstas e a barra, as já concluídas.</span>
        <span className="cargas-legenda-item">
          <i className="cargas-ponto agendar" /> precisa de data
        </span>
        <span className="cargas-legenda-item">
          <i className="cargas-ponto atraso" /> chega depois do agendado
        </span>
      </p>

      <div className="cargas-corpo">
        <CalendarioMes
          dias={dias}
          mes={mes}
          hoje={hoje}
          porDia={porDia}
          selecionado={selecionado}
          arrastando={arrastando !== null}
          diaAlvo={diaAlvo}
          onSelecionar={(dia) => {
            setSelecionado(dia);
            setAba('dia');
            mostrarPainel();
          }}
          onAlvo={setDiaAlvo}
          onSoltar={soltarEm}
        />
        <PainelDoDia
          dia={selecionado}
          itensDoDia={porDia.get(selecionado) ?? []}
          pendentes={pendentes}
          aba={aba}
          onAba={setAba}
          onOpenOrder={onOpenOrder}
          onArrastar={setArrastando}
        />
      </div>
    </div>
  );
}
