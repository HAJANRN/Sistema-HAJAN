import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { api } from '../api';
import { STATUS_LABEL, TYPE_CLASS, TYPE_LABEL, TYPE_SOURCE, type DeliveryStatus } from '../types';
import { fmtDate, fmtKg, shiftISO, todayISO, weekdayShort } from '../utils';
import { PERIODOS, limites, type Periodo } from '../periodo';
import { montarPainel, resumoDoPeriodo, type Contagem } from '../logistica/painel';
import type { Anomalia } from '../anomalias/regras';
import { FichaAnomalia } from './anomalias/FichaAnomalia';
import '../anomalias.css';
import '../painel-logistica.css';

// do que já terminou para o que ainda falta: é a ordem das barras
const ORDEM: DeliveryStatus[] = ['entregue', 'no_cliente', 'em_rota', 'recusado', 'pendente'];
const POR_PAGINA = 10;

const ALERTAS = [
  { id: 'atrasadas', rotulo: 'Atrasadas', tom: 'bad' },
  { id: 'semAtualizacao', rotulo: 'Sem atualização', tom: 'warn' },
  { id: 'semInstrucao', rotulo: 'Sem instrução', tom: 'warn' },
  { id: 'anomalias', rotulo: 'Anomalias abertas', tom: 'bad' },
] as const;
type AlertaId = (typeof ALERTAS)[number]['id'];

const legenda = (c: Contagem) =>
  ORDEM.filter((s) => c.porStatus[s]).map((s) => `${c.porStatus[s]} ${STATUS_LABEL[s].toLowerCase()}`).join(', ') || 'sem entregas';

function Segmentos({ contagem }: { contagem: Contagem }) {
  return (
    <>
      {ORDEM.filter((s) => contagem.porStatus[s]).map((s) => (
        <i key={s} className={`pl-seg ${s}`} style={{ flexGrow: contagem.porStatus[s] }} title={`${STATUS_LABEL[s]}: ${contagem.porStatus[s]}`} />
      ))}
    </>
  );
}

export function LogisticaDashboardScreen({ onOpenOrder }: { onOpenOrder: (id: string) => void }) {
  const hoje = todayISO();
  const [escolhido, setEscolhido] = useState<AlertaId | null>(null);
  const [mostrar, setMostrar] = useState(POR_PAGINA);
  const [periodo, setPeriodo] = useState<Periodo>('30d');
  const [anomalias, setAnomalias] = useState<Anomalia[] | null>(null);
  const [aberta, setAberta] = useState<number | null>(null);

  const carregarAnomalias = useCallback(() => {
    api.anomalias().then(setAnomalias).catch(() => setAnomalias(null));
  }, []);
  useEffect(carregarAnomalias, [carregarAnomalias]);

  // sem limite à frente: a semana e o "sem instrução" olham o que ainda vai entregar
  const recentes = useLiveQuery(() => db.orders.where('deliveryDate').aboveOrEqual(shiftISO(hoje, -30)).toArray(), [hoje]);
  const { de, ate } = limites(periodo);
  const doPeriodo = useLiveQuery(() => db.orders.where('deliveryDate').between(de, ate, true, true).toArray(), [de, ate]);

  const painel = useMemo(() => montarPainel(recentes ?? [], anomalias, hoje), [recentes, anomalias, hoje]);
  const resumo = useMemo(() => resumoDoPeriodo(doPeriodo ?? []), [doPeriodo]);

  if (aberta !== null) {
    return (
      <section className="vendas-screen">
        <FichaAnomalia
          id={aberta}
          rotuloVoltar="Voltar ao painel"
          onMudou={carregarAnomalias}
          onVoltar={() => {
            setAberta(null);
            carregarAnomalias();
          }}
        />
      </section>
    );
  }
  if (recentes === undefined) {
    return (
      <section className="empty">
        <h3>Carregando…</h3>
      </section>
    );
  }

  const ativo: AlertaId = escolhido ?? ALERTAS.find((a) => painel.alertas[a.id]?.length)?.id ?? 'atrasadas';
  const lista = painel.alertas[ativo] ?? [];
  const maiorDia = Math.max(1, ...painel.semana.map((d) => d.total));
  const feitas = painel.hoje.porStatus.entregue;

  return (
    <div className="pl">
      <header className="pl-topo">
        <h2>Dashboard logístico</h2>
        <span>{weekdayShort(hoje)}, {fmtDate(hoje)}</span>
      </header>

      <div className="pl-alertas">
        {ALERTAS.map((alerta) => {
          const total = painel.alertas[alerta.id]?.length;
          return (
            <button
              key={alerta.id}
              type="button"
              className={`pl-alerta ${total ? alerta.tom : total === 0 ? 'ok' : ''}`}
              aria-pressed={ativo === alerta.id}
              onClick={() => {
                setEscolhido(alerta.id);
                setMostrar(POR_PAGINA);
              }}
            >
              <span>{alerta.rotulo}</span>
              <strong>{total ?? '—'}</strong>
            </button>
          );
        })}
      </div>

      <div className="pl-grade">
        <div className="pl-coluna">
          <section className="panel pl-painel">
            <div className="pl-titulo">
              <h3>Hoje</h3>
              <span>
                <strong>{feitas}</strong> de {painel.hoje.total} entregues
              </span>
            </div>
            <div className="pl-barra" role="img" aria-label={`Hoje: ${legenda(painel.hoje)}`}>
              <Segmentos contagem={painel.hoje} />
            </div>
            <ul className="pl-legenda">
              {ORDEM.map((s) => (
                <li key={s}>
                  <i className={`pl-seg ${s}`} aria-hidden="true" />
                  {STATUS_LABEL[s]} <strong>{painel.hoje.porStatus[s]}</strong>
                </li>
              ))}
            </ul>
          </section>

          <section className="panel pl-painel">
            <div className="pl-titulo">
              <h3>Semana</h3>
              <span>
                {fmtDate(painel.semana[0].dia)} a {fmtDate(painel.semana[6].dia)}
              </span>
            </div>
            <ol className="pl-semana">
              {painel.semana.map((dia) => (
                <li key={dia.dia} className={dia.dia === hoje ? 'hoje' : ''} aria-label={`${fmtDate(dia.dia)}: ${legenda(dia)}`}>
                  <strong>{dia.total || ''}</strong>
                  <div className="pl-trilho">
                    <div className="pl-coluna-dia" style={{ height: `${(dia.total / maiorDia) * 100}%` }}>
                      <Segmentos contagem={dia} />
                    </div>
                  </div>
                  <span>{weekdayShort(dia.dia)}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <section className="panel pl-painel pl-lista">
          <div className="pl-titulo">
            <h3>{ALERTAS.find((a) => a.id === ativo)!.rotulo}</h3>
            <span>{lista.length}</span>
          </div>
          {lista.length === 0 ? (
            <p className="pl-vazio">{ativo === 'anomalias' && anomalias === null ? 'Indisponível agora' : 'Nada aqui'}</p>
          ) : (
            <ul>
              {lista.slice(0, mostrar).map((item) => (
                <li key={item.chave}>
                  <button type="button" onClick={() => (item.pedidoId ? onOpenOrder(item.pedidoId) : setAberta(Number(item.chave)))}>
                    <span>
                      <strong>{item.titulo}</strong>
                      <small>{item.detalhe}</small>
                    </span>
                    <time dateTime={item.data}>{fmtDate(item.data)}</time>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {lista.length > mostrar && (
            <button type="button" className="pl-mais" onClick={() => setMostrar((n) => n + POR_PAGINA)}>
              Ver mais {Math.min(POR_PAGINA, lista.length - mostrar)}
            </button>
          )}
        </section>
      </div>

      <section className="panel pl-painel">
        <div className="pl-titulo">
          <h3>Resumo</h3>
          <div className="segmented" role="group" aria-label="Período do resumo">
            {PERIODOS.map((opcao) => (
              <button
                key={opcao.id}
                type="button"
                className={periodo === opcao.id ? 'active' : ''}
                aria-pressed={periodo === opcao.id}
                onClick={() => setPeriodo(opcao.id)}
              >
                {opcao.label}
              </button>
            ))}
          </div>
        </div>
        <dl className="pl-totais">
          <div><dt>Pedidos</dt><dd>{resumo.pedidos}</dd></div>
          <div><dt>Entregas</dt><dd>{resumo.entregas}</dd></div>
          <div><dt>Finalizadas</dt><dd>{resumo.entregas ? Math.round((resumo.finalizadas / resumo.entregas) * 100) : 0}%</dd></div>
          <div>
            <dt>Peso</dt>
            <dd>{fmtKg(resumo.kg)}</dd>
            {resumo.semPeso > 0 && <dd className="pl-nota">{resumo.semPeso} sem peso</dd>}
          </div>
        </dl>
        {resumo.porTipo.length > 0 && (
          <div className="pedidos-table-wrap">
            <table className="pedidos-table">
              <thead>
                <tr><th>Tipo</th><th>Pedidos</th><th>Entregas</th><th>Finalizadas</th></tr>
              </thead>
              <tbody>
                {resumo.porTipo.map((linha) => (
                  <tr key={linha.tipo}>
                    <td>
                      <span className={`type-pill ${TYPE_CLASS[linha.tipo]}`}>{TYPE_SOURCE[linha.tipo]}</span> {TYPE_LABEL[linha.tipo]}
                    </td>
                    <td className="pedido-destinos">{linha.pedidos}</td>
                    <td className="pedido-destinos">{linha.entregas}</td>
                    <td className="pedido-destinos">{linha.finalizadas}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
