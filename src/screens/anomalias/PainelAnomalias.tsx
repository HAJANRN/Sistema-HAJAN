import { useEffect, useState } from 'react';
import { api } from '../../api';
import { ETAPAS, resumoPainel, TIPOS, type Anomalia } from '../../anomalias/regras';
import { ROTULO_ETAPA, rotuloTipo } from '../../anomalias/rotulos';
import { fmtMoney } from '../../utils';

const nf1 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

/** Números gerais das anomalias: dinheiro parado, tempo médio por etapa e resultado do mês. */
export function PainelAnomalias() {
  const [lista, setLista] = useState<Anomalia[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    api
      .anomalias({ etapa: '', tipo: '', q: '' })
      .then(setLista)
      .catch((cause) => setErro(cause instanceof Error ? cause.message : 'não consegui carregar as anomalias'));
  }, []);

  if (erro) return <p className="alert" role="alert">{erro}</p>;
  if (lista === null) return <p className="hint">Carregando anomalias…</p>;

  const r = resumoPainel(lista, new Date());
  const totalParado = ETAPAS.reduce((s, e) => s + r.paradoPorEtapa[e], 0);
  const diferenca = r.aprovadoMes - r.pedidoMes;

  return (
    <div className="anomalia-painel">
      <div className="anomalia-cartoes">
        <div className="card">
          <span className="hint">Valor parado (em aberto)</span>
          <strong>{fmtMoney(totalParado)}</strong>
          <span className="hint">usa o valor faturado quando o valor pedido está vazio</span>
        </div>
        <div className="card">
          <span className="hint">Pedido no mês (AP recebida, com aprovado)</span>
          <strong>{fmtMoney(r.pedidoMes)}</strong>
        </div>
        <div className="card">
          <span className="hint">Aprovado no mês</span>
          <strong>{fmtMoney(r.aprovadoMes)}</strong>
        </div>
        <div className="card">
          <span className="hint">Aprovado menos pedido</span>
          <strong>{fmtMoney(diferenca)}</strong>
        </div>
      </div>

      <div className="card vendas-lista">
        <h3>Parado por etapa</h3>
        <table>
          <thead>
            <tr>
              <th>Etapa</th>
              <th className="num">Valor parado</th>
              <th className="num">Tempo médio até a próxima (h)</th>
            </tr>
          </thead>
          <tbody>
            {ETAPAS.map((e) => {
              const horas = r.tempoMedioHorasPorEtapa[e];
              return (
                <tr key={e}>
                  <td>{ROTULO_ETAPA[e]}</td>
                  <td className="num">{fmtMoney(r.paradoPorEtapa[e])}</td>
                  <td className="num">{horas === undefined ? '—' : nf1.format(horas)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="card vendas-lista">
        <h3>Parado por tipo</h3>
        <table>
          <thead>
            <tr>
              <th>Tipo</th>
              <th className="num">Valor parado</th>
            </tr>
          </thead>
          <tbody>
            {TIPOS.map((t) => (
              <tr key={t.valor}>
                <td>{rotuloTipo(t.valor)}</td>
                <td className="num">{fmtMoney(r.paradoPorTipo[t.valor])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
