import { useMemo, useState } from 'react';
import type { SituacaoFaturamento } from '../../cargas/faturamento';
import { filtrarCarros } from '../../cargas/filtrarCarros';
import { useCarros } from '../../cargas/useCarros';
import { mesesComPedidos } from '../../filtros';
import { productKey, productLabel, type OrderType } from '../../types';
import { BarraCargas } from './BarraCargas';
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
  const [mes, setMes] = useState<string | null>(null);
  const [cliente, setCliente] = useState<string | null>(null);
  const [produto, setProduto] = useState<string | null>(null);
  const [faturamento, setFaturamento] = useState<SituacaoFaturamento | null>(null);
  const pedidos = useCarros();
  const noCalendario = visao === 'calendario';

  const carros = useMemo(
    () =>
      filtrarCarros(pedidos ?? [], {
        ...filtro,
        periodo: noCalendario ? 'tudo' : filtro.periodo,
        data: date,
        mes,
        cliente,
        produto,
        faturamento,
      }),
    [pedidos, filtro, noCalendario, date, mes, cliente, produto, faturamento],
  );

  const meses = useMemo(() => mesesComPedidos(pedidos ?? []), [pedidos]);
  const { clientes, produtos } = useMemo(() => {
    const porCliente = new Map<string, number>();
    const porProduto = new Map<string, { label: string; count: number }>();
    for (const entrega of (pedidos ?? []).flatMap((p) => p.deliveries)) {
      const nome = entrega.name.trim();
      if (nome) porCliente.set(nome, (porCliente.get(nome) ?? 0) + 1);
      for (const item of entrega.products ?? []) {
        const atual = porProduto.get(productKey(item)) ?? { label: productLabel(item), count: 0 };
        porProduto.set(productKey(item), { label: atual.label, count: atual.count + 1 });
      }
    }
    const porNome = (a: string, b: string) => a.localeCompare(b, 'pt-BR');
    return {
      clientes: [...porCliente].map(([nome, contagem]) => ({ nome, contagem })).sort((a, b) => porNome(a.nome, b.nome)),
      produtos: [...porProduto].map(([key, o]) => ({ key, ...o })).sort((a, b) => porNome(a.label, b.label)),
    };
  }, [pedidos]);

  // um mês escolhido vale o mês inteiro; o calendário abre nele
  const escolherMes = (novo: string | null) => {
    setMes(novo);
    if (novo) setFiltro((atual) => ({ ...atual, periodo: 'tudo' }));
  };
  const filtrosAtivos = [filtro.tipo !== 'todos', faturamento, mes, cliente, produto, filtro.pesquisa.trim()].filter(Boolean).length;
  const limpar = () => {
    mudarFiltro({ tipo: 'todos', pesquisa: '' });
    setMes(null);
    setCliente(null);
    setProduto(null);
    setFaturamento(null);
  };

  const mudarFiltro = (parcial: Partial<EstadoFiltros>) => {
    if (parcial.periodo && parcial.periodo !== 'tudo') setMes(null);
    if (parcial.tipo) localStorage.setItem(TIPO_KEY, parcial.tipo);
    setFiltro((atual) => ({ ...atual, ...parcial }));
  };

  return (
    <section className="cargas-visoes cargas-tela" aria-label="Cargas">
      <BarraCargas
        query={filtro.pesquisa}
        onQuery={(pesquisa) => mudarFiltro({ pesquisa })}
        meses={meses}
        mes={mes}
        onMes={escolherMes}
        clientes={clientes}
        cliente={cliente}
        onCliente={setCliente}
        produtos={produtos}
        produto={produto}
        onProduto={setProduto}
        tipo={filtro.tipo === 'todos' ? 'all' : filtro.tipo}
        onTipo={(tipo) => mudarFiltro({ tipo: tipo === 'all' ? 'todos' : tipo })}
        situacao={faturamento}
        onSituacao={setFaturamento}
        filtrosAtivos={filtrosAtivos}
        onLimpar={limpar}
      />
      {!noCalendario && <FiltrosVisoes filtro={filtro} onChange={mudarFiltro} date={date} onDateChange={onDateChange} />}
      <ImportarDevolucoes />
      {pedidos === undefined && <p className="hint">Carregando…</p>}
      {pedidos !== undefined && visao === 'lista' && <CarrosLista carros={carros} onOpenOrder={onOpenOrder} />}
      {pedidos !== undefined && visao === 'quadro' && <CarrosQuadro carros={carros} onOpenOrder={onOpenOrder} />}
      {pedidos !== undefined && visao === 'calendario' && (
        <CarrosCalendario key={mes ?? ''} carros={carros} mesInicial={mes ?? date.slice(0, 7)} onOpenOrder={onOpenOrder} />
      )}
    </section>
  );
}
