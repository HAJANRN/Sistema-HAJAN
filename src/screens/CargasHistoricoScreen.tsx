import { useEffect, useState } from 'react';
import { api, type CargaHistorico, type CargaSemPedido, type VinculoManual } from '../api';
import { fmtMoney } from '../utils';
import '../cargas.css';

const ESPERA_BUSCA_MS = 300;
const DIAS_PADRAO = 30;
const DIAS_SEM_PEDIDO = 60;

function diaIso(data: Date): string {
  return new Date(data.getTime() - data.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

const dataBr = (iso: string) => iso.split('-').reverse().join('/');
const juntar = (valores: string[]) => (valores.length ? valores.join(', ') : '—');
/** "Motorista CPF 000" é o nome provisório: mostra só o CPF, como no cartão. */
const motoristas = (nomes: string[]) => juntar(nomes.map((nome) => nome.replace(/^Motorista\s+(?=CPF )/i, '')));
const kg = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });

/** Notas que chegaram do Drive e não pertencem a nenhum pedido (nem pela Inst. Filial, nem pelo faturamento). */
function VincularAoPedido({ casamentos, aoVincular }: { casamentos: string[]; aoVincular: () => void }) {
  const [numero, setNumero] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  if (!casamentos.length) return null;

  const vincular = async () => {
    setEnviando(true);
    setErro(null);
    try {
      await api.vincularNotas(casamentos, Number(numero));
      aoVincular();
    } catch (cause) {
      setErro(cause instanceof Error ? cause.message : 'não consegui vincular');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <span>
      <input
        type="number"
        min={1}
        inputMode="numeric"
        aria-label="Número do pedido"
        placeholder="Pedido"
        value={numero}
        onChange={(e) => setNumero(e.target.value)}
        style={{ width: '6rem' }}
      />{' '}
      <button type="button" disabled={enviando || !numero} onClick={() => void vincular()}>
        Vincular
      </button>
      {erro && (
        <span className="hint" role="alert">
          {' '}
          {erro}
        </span>
      )}
    </span>
  );
}

/** Notas ligadas à mão a um pedido, com o botão para desfazer o vínculo. */
function VinculosManuais({ versao, aoDesfazer }: { versao: number; aoDesfazer: () => void }) {
  const [lista, setLista] = useState<VinculoManual[]>([]);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    api
      .vinculosManuais()
      .then((v) => ativo && setLista(v))
      .catch(() => ativo && setLista([]));
    return () => {
      ativo = false;
    };
  }, [versao]);

  const desfazer = async (casamento: string) => {
    setErro(null);
    try {
      await api.desvincularNota(casamento);
      aoDesfazer();
    } catch (cause) {
      setErro(cause instanceof Error ? cause.message : 'não consegui desfazer o vínculo');
    }
  };

  if (!lista.length) return null;
  return (
    <div className="cargas-tabela-rolagem">
      <h3>Notas vinculadas à mão</h3>
      {erro && (
        <p className="hint" role="alert">
          {erro}
        </p>
      )}
      <table className="cargas-tabela cargas-tabela-historico">
        <thead>
          <tr>
            <th>Nota</th>
            <th>Cliente</th>
            <th className="num">Valor</th>
            <th>Pedido</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {lista.map((v) => (
            <tr key={v.casamento}>
              <td>{v.casamento}</td>
              <td>{v.destinatario ?? '—'}</td>
              <td className="num">{v.valor == null ? '—' : fmtMoney(v.valor)}</td>
              <td>{v.numero}</td>
              <td>
                <button type="button" onClick={() => void desfazer(v.casamento)}>
                  Desfazer vínculo
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NotasSemPedido() {
  const [cargas, setCargas] = useState<CargaSemPedido[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    const controle = new AbortController();
    api
      .notasSemPedido(DIAS_SEM_PEDIDO, controle.signal)
      .then(setCargas)
      .catch((cause) => {
        if (!controle.signal.aborted) setErro(cause instanceof Error ? cause.message : 'não consegui listar as notas sem pedido');
      });
    return () => controle.abort();
  }, [versao]);

  const vazio = !cargas || cargas.length === 0;
  return (
    <section className="cargas-visoes cargas-tela" aria-labelledby="notas-sem-pedido-titulo">
      <div className="cargas-filtros">
        <div className="cargas-filtro-titulo">
          <h2 id="notas-sem-pedido-titulo">Notas sem pedido{cargas ? ` (${cargas.length})` : ''}</h2>
          <p>Notas dos últimos {DIAS_SEM_PEDIDO} dias cuja Inst. Filial não é de nenhum pedido e que não estão no faturamento.</p>
        </div>
      </div>
      {erro && (
        <p className="hint" role="alert">
          {erro}
        </p>
      )}
      {cargas && vazio && !erro && <p className="hint">Toda nota recebida tem pedido.</p>}
      <VinculosManuais versao={versao} aoDesfazer={() => setVersao((v) => v + 1)} />
      {cargas && cargas.length > 0 && (
        <div className="cargas-tabela-rolagem">
          <table className="cargas-tabela cargas-tabela-historico">
            <thead>
              <tr>
                <th>Data</th>
                <th>Inst. Filial</th>
                <th>Clientes</th>
                <th>Notas</th>
                <th className="num">Kg</th>
                <th className="num">Valor</th>
                <th>Vincular ao pedido</th>
              </tr>
            </thead>
            <tbody>
              {cargas.map((c) => (
                <tr key={c.instFilial ?? c.notas[0].chave}>
                  <td>{c.data ? dataBr(c.data) : '—'}</td>
                  <td>{c.instFilial ?? '—'}</td>
                  <td>{juntar(c.clientes)}</td>
                  <td>{c.notas.map((n) => n.numero).join(', ')}</td>
                  <td className="num">{kg(c.kg)}</td>
                  <td className="num">{fmtMoney(c.valor)}</td>
                  <td>
                    <VincularAoPedido
                      casamentos={c.notas.flatMap((n) => (n.casamento ? [n.casamento] : []))}
                      aoVincular={() => setVersao((v) => v + 1)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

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
    <>
    <NotasSemPedido />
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
    </>
  );
}
