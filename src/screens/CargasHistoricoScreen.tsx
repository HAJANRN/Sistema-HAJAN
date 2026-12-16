import { useEffect, useState } from 'react';
import { api, type CargaHistorico } from '../api';
import { fmtMoney } from '../utils';
import '../cargas.css';

const ESPERA_BUSCA_MS = 300;
const DIAS_PADRAO = 30;

function diaIso(data: Date): string {
  return new Date(data.getTime() - data.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

const dataBr = (iso: string) => iso.split('-').reverse().join('/');
const juntar = (valores: string[]) => (valores.length ? valores.join(', ') : '—');
/** "Motorista CPF 000" é o nome provisório: mostra só o CPF, como no cartão. */
const motoristas = (nomes: string[]) => juntar(nomes.map((nome) => nome.replace(/^Motorista\s+(?=CPF )/i, '')));
const kg = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });

/** Histórico de cargas montado das notas fiscais: placa, transportadora, motorista e Inst. Filial. */
export function CargasHistoricoScreen() {
  const [de, setDe] = useState(() => diaIso(new Date(Date.now() - DIAS_PADRAO * 86400000)));
  const [ate, setAte] = useState(() => diaIso(new Date()));
  const [busca, setBusca] = useState('');
  const [cargas, setCargas] = useState<CargaHistorico[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    const controle = new AbortController();
    const espera = setTimeout(() => {
      setCarregando(true);
      api
        .historicoCargas({ de, ate, q: busca.trim() }, controle.signal)
        .then((lista) => {
          setCargas(lista);
          setErro(null);
        })
        .catch((cause) => {
          if (controle.signal.aborted) return;
          setErro(cause instanceof Error ? cause.message : 'não consegui carregar o histórico');
        })
        .finally(() => {
          if (!controle.signal.aborted) setCarregando(false);
        });
    }, ESPERA_BUSCA_MS);
    return () => {
      clearTimeout(espera);
      controle.abort();
    };
  }, [de, ate, busca]);

  return (
    <section className="cargas-visoes cargas-tela" aria-labelledby="cargas-historico-titulo">
      <div className="cargas-filtros">
        <div className="cargas-filtro-titulo">
          <h2 id="cargas-historico-titulo">Histórico de cargas</h2>
          <p>Montado das notas fiscais do Drive: uma carga por Inst. Filial. Notas canceladas ficam de fora.</p>
        </div>
        <label className="cargas-filtro-data">
          <span>De</span>
          <input type="date" value={de} onChange={(e) => setDe(e.target.value)} />
        </label>
        <label className="cargas-filtro-data">
          <span>Até</span>
          <input type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
        </label>
        <label className="cargas-filtro-campo cargas-filtro-busca">
          <span>Buscar</span>
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="placa, motorista, transportadora, filial ou cliente" />
        </label>
      </div>

      {erro && (
        <p className="hint" role="alert">
          {erro}
        </p>
      )}
      {!erro && !carregando && cargas.length === 0 && <p className="hint">Nenhuma carga nesse período.</p>}

      {cargas.length > 0 && (
        <div className="cargas-tabela-rolagem">
          <table className="cargas-tabela cargas-tabela-historico" aria-busy={carregando}>
            <thead>
              <tr>
                <th>Data</th>
                <th>Inst. Filial</th>
                <th>Instrução</th>
                <th>Placas</th>
                <th>Transportadora</th>
                <th>Motorista</th>
                <th className="num">Notas</th>
                <th className="num">Clientes</th>
                <th className="num">Kg</th>
                <th className="num">Valor</th>
              </tr>
            </thead>
            <tbody>
              {cargas.map((c) => (
                <tr key={c.instFilial}>
                  <td>{dataBr(c.data)}</td>
                  <td>{c.instFilial}</td>
                  <td>{c.instrucao ?? '—'}</td>
                  <td>{juntar(c.placas)}</td>
                  <td>{juntar(c.transportadoras)}</td>
                  <td>{motoristas(c.motoristas)}</td>
                  <td className="num">{c.notas}</td>
                  <td className="num">{c.clientes}</td>
                  <td className="num">{kg(c.kg)}</td>
                  <td className="num">{fmtMoney(c.valor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
