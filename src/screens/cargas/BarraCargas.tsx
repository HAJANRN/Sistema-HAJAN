import { useEffect, useRef, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { SITUACAO_FATURAMENTO_LABEL, SITUACOES_FATURAMENTO, type SituacaoFaturamento } from '../../cargas/faturamento';
import { TYPE_LABEL } from '../../types';
import type { mesesComPedidos } from '../../filtros';
import { FiltroMes } from '../FiltroMes';
import { FiltroPesquisavel } from '../FiltroPesquisavel';
import '../../cargas-barra.css';

export type TipoBarra = 'all' | 'CXS' | 'PCS' | 'CHQ' | 'SPG';

interface Props {
  query: string;
  onQuery: (v: string) => void;
  meses: ReturnType<typeof mesesComPedidos>;
  mes: string | null;
  onMes: (v: string | null) => void;
  clientes: { nome: string; contagem: number }[];
  cliente: string | null;
  onCliente: (v: string | null) => void;
  produtos: { key: string; label: string; count: number }[];
  produto: string | null;
  onProduto: (v: string | null) => void;
  tipo: TipoBarra;
  onTipo: (v: TipoBarra) => void;
  situacao: SituacaoFaturamento | null;
  onSituacao: (v: SituacaoFaturamento | null) => void;
  filtrosAtivos: number;
  onLimpar: () => void;
  /** Botões extras, antes do "Limpar filtros". */
  children?: ReactNode;
}

/** Barra de filtros de Cargas, igual em todas as visões. */
export function BarraCargas(p: Props) {
  // "/" leva direto à pesquisa, menos quando já se está digitando em outro campo
  const campoBusca = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const atalho = (evento: KeyboardEvent) => {
      if (evento.key !== '/' || (evento.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return;
      if (!campoBusca.current?.offsetParent) return;
      evento.preventDefault();
      campoBusca.current.focus();
    };
    document.addEventListener('keydown', atalho);
    return () => document.removeEventListener('keydown', atalho);
  }, []);

  return (
    <section className="toolbar barra-cargas">
      <div className="toolbar-linha">
        <label className="search-campo">
          <Search size={16} aria-hidden="true" />
          <input
            ref={campoBusca}
            type="search"
            className="search"
            aria-label="Pesquisar pedidos"
            placeholder="Pedido, placa, cliente ou produto"
            value={p.query}
            onChange={(event) => p.onQuery(event.target.value)}
          />
          {!p.query && <kbd aria-hidden="true">/</kbd>}
        </label>
        <FiltroMes meses={p.meses} valor={p.mes} onChange={p.onMes} />
        <FiltroPesquisavel
          className="client-jump"
          rotulo="Cliente"
          todos="Todos os clientes"
          ariaLabel="Filtrar por cliente"
          valor={p.cliente}
          onChange={p.onCliente}
          opcoes={p.clientes.map((c) => ({ valor: c.nome, texto: c.nome, contagem: c.contagem }))}
        />
        <FiltroPesquisavel
          className="product-jump"
          rotulo="Produto"
          todos="Todos os produtos"
          ariaLabel="Filtrar por produto"
          valor={p.produto}
          onChange={p.onProduto}
          opcoes={p.produtos.map((o) => ({ valor: o.key, texto: o.label, contagem: o.count }))}
        />
      </div>
      <div className="toolbar-linha toolbar-filtros">
        <div className="segmented" role="group" aria-label="Filtrar tipo de carne">
          {(['all', 'PCS', 'CXS', 'CHQ', 'SPG'] as TipoBarra[]).map((option) => (
            <button key={option} type="button" className={p.tipo === option ? 'active' : ''} aria-pressed={p.tipo === option} onClick={() => p.onTipo(option)}>
              {option !== 'all' && <i className={`ponto tipo-${option.toLowerCase()}`} aria-hidden="true" />}
              {option === 'all' ? 'Todos' : TYPE_LABEL[option]}
            </button>
          ))}
        </div>
        <div className="segmented" role="group" aria-label="Filtrar situação do pedido">
          {SITUACOES_FATURAMENTO.map((option) => (
            <button
              key={option}
              type="button"
              className={p.situacao === option ? 'active' : ''}
              aria-pressed={p.situacao === option}
              onClick={() => p.onSituacao(p.situacao === option ? null : option)}
            >
              <i className={`ponto sit-${option}`} aria-hidden="true" />
              {SITUACAO_FATURAMENTO_LABEL[option]}
            </button>
          ))}
        </div>
        {p.children}
        {p.filtrosAtivos > 0 && (
          <button type="button" className="limpar-filtros" onClick={p.onLimpar}>
            <X size={14} aria-hidden="true" />
            Limpar filtros ({p.filtrosAtivos})
          </button>
        )}
      </div>
    </section>
  );
}
