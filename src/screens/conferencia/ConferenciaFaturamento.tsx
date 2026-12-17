import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, RefreshCw } from 'lucide-react';
import { request } from '../../api';

const BASE = '/api/anomalias/conferencia-faturamento';

interface Divergencia {
  id: number;
  tipo: string;
  rotulo: string;
  pedido: string;
  detalhe: string;
}
interface Painel {
  relatorio: { nome: string; emailEm: string; pedidos: number } | null;
  divergencias: Divergencia[];
}

const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'short' });

/** O que o relatório de faturamento da JBS tem de diferente dos pedidos HAJAN; chega sozinho pelo e-mail. */
export function ConferenciaFaturamento() {
  const [painel, setPainel] = useState<Painel | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const executar = useCallback(async (chamada: () => Promise<Painel>) => {
    setOcupado(true);
    try {
      setPainel(await chamada());
      setErro('');
    } catch (causa) {
      setErro(causa instanceof Error && causa.message ? causa.message : 'Não consegui carregar. Atualize a página.');
    } finally {
      setOcupado(false);
    }
  }, []);

  useEffect(() => {
    void executar(() => request<Painel>(BASE));
  }, [executar]);

  if (!painel) {
    return (
      <section className="vendas-screen">
        {erro ? <p className="session-error" role="alert">{erro}</p> : <p className="hint">Carregando…</p>}
      </section>
    );
  }
  const { relatorio, divergencias } = painel;
  const grupos = [...new Set(divergencias.map((d) => d.rotulo))];

  return (
    <section className="vendas-screen conf-fat">
      <header className="abat-chamada">
        <h2>{!relatorio ? 'Nenhum relatório de faturamento recebido ainda' : divergencias.length ? `${divergencias.length} ${divergencias.length === 1 ? 'divergência' : 'divergências'} no faturamento` : 'Faturamento confere com os pedidos'}</h2>
        {relatorio && (
          <p>
            Relatório “{relatorio.nome || 'faturamento'}” de {dataHora(relatorio.emailEm)} · {relatorio.pedidos} pedidos.
          </p>
        )}
      </header>
      {relatorio && (
        <div className="conf-fat-acoes">
          <button type="button" className="btn small ghost" disabled={ocupado} onClick={() => void executar(() => request<Painel>(`${BASE}/conferir`, { method: 'POST' }))}>
            <RefreshCw size={14} aria-hidden="true" /> {ocupado ? 'Conferindo…' : 'Conferir de novo'}
          </button>
          <a className="btn small ghost" href={`${BASE}/arquivo`} download>
            <Download size={14} aria-hidden="true" /> Baixar o relatório
          </a>
        </div>
      )}
      {erro && <p className="session-error" role="alert">{erro}</p>}
      {grupos.map((rotulo) => (
        <section key={rotulo} className="conf-fat-grupo">
          <h3>{rotulo}</h3>
          <ul>
            {divergencias.filter((d) => d.rotulo === rotulo).map((d) => (
              <li key={d.id}>
                <div>
                  <strong>Pedido JBS {d.pedido}</strong>
                  <span>{d.detalhe}</span>
                </div>
                <button type="button" className="btn small ghost" disabled={ocupado} onClick={() => void executar(() => request<Painel>(`${BASE}/${d.id}/resolver`, { method: 'POST' }))}>
                  <CheckCircle2 size={14} aria-hidden="true" /> Resolvido
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}
