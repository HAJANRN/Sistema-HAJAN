import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, RefreshCw, Truck, Upload } from 'lucide-react';
import { request, requestPlanilha } from '../../api';
import { CabecalhoAba } from '../anomalias/CabecalhoAba';
import { avisarPendencias } from '../anomalias/pendencias';

const BASE = '/api/anomalias/conferencia-faturamento';

interface Divergencia {
  id: number;
  tipo: string;
  rotulo: string;
  pedido: string;
  detalhe: string;
  usaPlaca?: boolean;
}
interface Painel {
  relatorio: { nome: string; emailEm: string; pedidos: number } | null;
  divergencias: Divergencia[];
}
type Envio = Painel & { ignorada?: boolean; novas?: number };
type ResultadoPlaca = Painel & { feitos: string[]; falhas: string[] };

const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'short' });

/** O que o relatório de faturamento da JBS tem de diferente dos pedidos HAJAN; chega sozinho pelo e-mail. */
export function ConferenciaFaturamento() {
  const [painel, setPainel] = useState<Painel | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [envio, setEnvio] = useState('');

  const executar = useCallback(async (chamada: () => Promise<Painel>) => {
    setOcupado(true);
    try {
      setPainel(await chamada());
      setErro('');
      avisarPendencias();
    } catch (causa) {
      setErro(causa instanceof Error && causa.message ? causa.message : 'Não consegui carregar. Atualize a página.');
    } finally {
      setOcupado(false);
    }
  }, []);

  useEffect(() => {
    void executar(() => request<Painel>(BASE));
  }, [executar]);

  const usarPlaca = async (id: number) => {
    await executar(async () => {
      const resposta = await request<ResultadoPlaca>(`${BASE}/${id}/usar-placa`, { method: 'POST' });
      setEnvio(
        resposta.falhas.length
          ? `Não consegui atualizar tudo: ${resposta.falhas.join('; ')}`
          : `Placa atualizada em ${resposta.feitos.join(', ')}.`,
      );
      return resposta;
    });
  };

  const enviar = async (arquivo: File) => {
    setEnvio('Enviando…');
    await executar(async () => {
      try {
        const resposta = await requestPlanilha<Envio>(`${BASE}/enviar?nome=${encodeURIComponent(arquivo.name)}`, arquivo, 'PUT');
        setEnvio(resposta.ignorada ? 'Esse relatório já tinha sido recebido.' : `Relatório recebido e conferido: ${resposta.novas ?? 0} divergência(s) nova(s).`);
        return resposta;
      } catch (causa) {
        setEnvio(causa instanceof Error && causa.message ? causa.message : 'Não consegui ler o arquivo.');
        return request<Painel>(BASE);
      }
    });
  };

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
      <CabecalhoAba
        titulo={!relatorio ? 'Nenhum relatório de faturamento recebido ainda' : divergencias.length ? `${divergencias.length} ${divergencias.length === 1 ? 'divergência' : 'divergências'} no faturamento` : 'Faturamento confere com os pedidos'}
        resumo={relatorio && `Relatório “${relatorio.nome || 'faturamento'}” de ${dataHora(relatorio.emailEm)} · ${relatorio.pedidos} pedidos.`}
      />
      <div className="conf-fat-acoes">
        <label className={`btn small${relatorio ? ' ghost' : ''}`}>
          <Upload size={14} aria-hidden="true" /> Enviar relatório de faturamento
          <input
            type="file"
            accept=".xlsx"
            className="conf-fat-arquivo"
            aria-label="Enviar relatório de faturamento"
            onChange={(e) => {
              const escolhido = e.target.files?.[0];
              e.target.value = '';
              if (escolhido) void enviar(escolhido);
            }}
          />
        </label>
        {envio && <small role="status">{envio}</small>}
      </div>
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
                <div className="conf-fat-botoes">
                  {d.usaPlaca && (
                    <button type="button" className="btn small" disabled={ocupado} onClick={() => void usarPlaca(d.id)}>
                      <Truck size={14} aria-hidden="true" /> Usar a placa do faturamento
                    </button>
                  )}
                  <button type="button" className="btn small ghost" disabled={ocupado} onClick={() => void executar(() => request<Painel>(`${BASE}/${d.id}/resolver`, { method: 'POST' }))}>
                    <CheckCircle2 size={14} aria-hidden="true" /> Resolvido
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}
