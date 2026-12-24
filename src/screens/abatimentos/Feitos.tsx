import { useState } from 'react';
import { aceitou, conferenciaDe, diaCurto as dia, filtrarFeitos, resumo, type Conferencia } from '../../abatimentos/conferencia';
import { dinheiro } from '../../abatimentos/regras';
import type { Pedido } from '../../abatimentos/tipos';
import { AcoesDoPedido } from './AcoesDoPedido';

const NOMES: Record<Conferencia, string> = {
  confirmado: 'Confirmado no boleto',
  jbs: 'Só a JBS respondeu',
  aguardando: 'Aguardando',
  conferir: 'Conferir',
};
const POR_VEZ = 50;
const SEM_FILTRO = { busca: '', de: '', ate: '' };

function saiu(p: Pedido) {
  if (p.prova) return `sim, ${dia(p.prova.em)}`;
  const tipo = conferenciaDe(p);
  return tipo === 'jbs' ? 'sem prova' : tipo === 'conferir' ? 'conferir' : 'ainda não';
}

export function Feitos({ pedidos, onMudou, onErro }: { pedidos: Pedido[]; onMudou: () => Promise<void>; onErro: (texto: string) => void }) {
  const [filtro, setFiltro] = useState(SEM_FILTRO);
  const [so, setSo] = useState<Conferencia | null>(null);
  const [quantos, setQuantos] = useState(POR_VEZ);

  const doPeriodo = filtrarFeitos(pedidos, filtro);
  const totais = resumo(doPeriodo);
  const lista = so ? doPeriodo.filter((p) => conferenciaDe(p) === so) : doPeriodo;
  const filtrando = Boolean(so || filtro.busca || filtro.de || filtro.ate);

  const mudar = (parte: Partial<typeof SEM_FILTRO>) => {
    setFiltro({ ...filtro, ...parte });
    setQuantos(POR_VEZ);
  };

  if (!pedidos.some((p) => p.situacao !== 'cancelado')) {
    return <section className="empty"><h3>Nenhum abatimento pedido ainda</h3></section>;
  }

  return (
    <div className="abat-feitos">
      <div className="abat-totais" role="group" aria-label="Filtrar pela conferência">
        {(Object.keys(NOMES) as Conferencia[]).map((tipo) => (
          <button
            key={tipo}
            type="button"
            className={`abat-total ${tipo}`}
            aria-pressed={so === tipo}
            onClick={() => {
              setSo(so === tipo ? null : tipo);
              setQuantos(POR_VEZ);
            }}
          >
            <span>{NOMES[tipo]}</span>
            <strong>{totais[tipo].quantos}</strong>
            <small>{dinheiro(totais[tipo].total)}</small>
          </button>
        ))}
      </div>

      <div className="abat-filtros">
        <label className="abat-campo">
          <span>Cliente ou nota</span>
          <input type="search" value={filtro.busca} onChange={(e) => mudar({ busca: e.target.value })} />
        </label>
        <label className="abat-campo">
          <span>De</span>
          <input type="date" value={filtro.de} onChange={(e) => mudar({ de: e.target.value })} />
        </label>
        <label className="abat-campo">
          <span>Até</span>
          <input type="date" value={filtro.ate} onChange={(e) => mudar({ ate: e.target.value })} />
        </label>
      </div>

      <p className="abat-soma" role="status">
        {lista.length} {lista.length === 1 ? 'pedido' : 'pedidos'} · <strong>{dinheiro(lista.reduce((s, p) => s + p.total, 0))}</strong>
        {filtrando && (
          <button
            type="button"
            className="link"
            onClick={() => {
              setSo(null);
              mudar(SEM_FILTRO);
            }}
          >
            Limpar filtros
          </button>
        )}
      </p>

      {!lista.length ? (
        <section className="empty"><h3>Nada encontrado</h3></section>
      ) : (
        <table className="abat-tabela">
          <thead>
            <tr>
              <th>Cliente</th>
              <th>Nota</th>
              <th className="num">Valor</th>
              <th>Pedido em</th>
              <th>JBS aceitou</th>
              <th>Saiu do boleto</th>
              <th aria-label="Ações" />
            </tr>
          </thead>
          <tbody>
            {lista.slice(0, quantos).map((p) => (
              <tr key={p.id}>
                <td className="cliente">{p.cliente.nome}</td>
                <td data-rotulo="Nota">{p.nf}</td>
                <td data-rotulo="Valor" className="num">{dinheiro(p.total)}</td>
                <td data-rotulo="Pedido em">{dia(p.criadoEm)}</td>
                <td data-rotulo="JBS aceitou">{aceitou(p)}</td>
                <td data-rotulo="Saiu do boleto">
                  <span className={`abat-marca ${conferenciaDe(p)}`}>{saiu(p)}</span>
                </td>
                <td className="acoes">
                  <AcoesDoPedido pedido={p} onMudou={onMudou} onErro={onErro} semMarcar />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {lista.length > quantos && (
        <button type="button" className="btn ghost abat-mais" onClick={() => setQuantos(quantos + POR_VEZ)}>
          Mostrar mais
        </button>
      )}
    </div>
  );
}
