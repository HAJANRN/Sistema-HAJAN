import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type AnomaliaPrazos } from '../api';
import { alertaTitulo, atrasada, diaBrasil, diasParada, ETAPAS, TIPOS, type Anomalia } from '../anomalias/regras';
import { emAndamento, ROTULO_ETAPA, rotuloTipo } from '../anomalias/rotulos';
import { fmtMoney } from '../utils';
import { CesLidas } from './anomalias/CesLidas';
import { FichaAnomalia } from './anomalias/FichaAnomalia';
import { PainelAnomalias } from './anomalias/PainelAnomalias';
import { PrazosAnomalias } from './anomalias/PrazosAnomalias';
import '../vendas.css';
import '../anomalias.css';

const mensagem = (cause: unknown, padrao: string) => (cause instanceof Error ? cause.message : padrao);
const DIAS_ALERTA_PADRAO = 3;
const MS_POR_DIA = 86_400_000;

/** Dias inteiros (UTC) entre hoje e o vencimento ISO; usado só no texto do selo. */
const diasAteVencer = (iso: string, agora: Date): number =>
  Math.floor(Date.parse(`${iso}T00:00:00Z`) / MS_POR_DIA) - diaBrasil(agora);

const textoVencimento = (dias: number): string => {
  if (dias < 0) return `Título vencido há ${-dias} dia${dias === -1 ? '' : 's'}`;
  if (dias === 0) return 'Título vence hoje';
  return `Título vence em ${dias} dia${dias === 1 ? '' : 's'}`;
};

type Aberta = { id: number | null };
type Aba = 'lista' | 'painel' | 'prazos';
const ABAS: { valor: Aba; rotulo: string }[] = [
  { valor: 'lista', rotulo: 'Lista' },
  { valor: 'painel', rotulo: 'Painel' },
  { valor: 'prazos', rotulo: 'Prazos' },
];

/** Anomalias ligadas a uma NF: da primeira comunicação ao boleto corrigido. */
export function AnomaliasNfScreen() {
  const [lista, setLista] = useState<Anomalia[] | null>(null);
  const [prazos, setPrazos] = useState<AnomaliaPrazos | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [erroPrazos, setErroPrazos] = useState<string | null>(null);
  const [etapa, setEtapa] = useState('');
  const [tipo, setTipo] = useState('');
  const [texto, setTexto] = useState('');
  const [busca, setBusca] = useState('');
  const [aberta, setAberta] = useState<Aberta | null>(null);
  const [aba, setAba] = useState<Aba>('lista');

  useEffect(() => {
    const espera = window.setTimeout(() => setBusca(texto.trim()), 250);
    return () => window.clearTimeout(espera);
  }, [texto]);

  const ultimoPedido = useRef(0);
  const carregar = useCallback(async () => {
    const pedido = ++ultimoPedido.current;
    try {
      const dados = await api.anomalias({ etapa, tipo, q: busca });
      if (pedido !== ultimoPedido.current) return;
      setLista(dados);
      setErro(null);
    } catch (cause) {
      if (pedido !== ultimoPedido.current) return;
      setErro(mensagem(cause, 'não consegui carregar as anomalias'));
    }
  }, [etapa, tipo, busca]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  useEffect(() => {
    api
      .anomaliaPrazos()
      .then(setPrazos)
      .catch((cause) => setErroPrazos(mensagem(cause, 'não consegui carregar os prazos')));
  }, []);

  if (aberta) {
    return (
      <section className="vendas-screen">
        <FichaAnomalia id={aberta.id} onVoltar={() => setAberta(null)} onMudou={() => void carregar()} />
      </section>
    );
  }

  const agora = new Date();
  const diasAlerta = prazos?.alerta_titulo_dias ?? DIAS_ALERTA_PADRAO;

  return (
    <section className="vendas-screen">
      <div className="card vendas-topo">
        <div>
          <h2>Anomalias de notas fiscais</h2>
          <p className="hint">Quebras, trocas e outros problemas por nota fiscal, até o boleto corrigido.</p>
        </div>
        <button type="button" className="btn" onClick={() => setAberta({ id: null })}>
          Nova anomalia
        </button>
      </div>

      <div className="anomalia-abas" role="group" aria-label="Seções">
        {ABAS.map((a) => (
          <button
            key={a.valor}
            type="button"
            className="btn ghost"
            aria-pressed={aba === a.valor}
            onClick={() => setAba(a.valor)}
          >
            {a.rotulo}
          </button>
        ))}
      </div>

      {aba === 'prazos' && <PrazosAnomalias onSalvo={setPrazos} />}
      {aba === 'painel' && (
        <>
          <PainelAnomalias />
        </>
      )}

      {aba === 'lista' && (
      <>
      <div className="card anomalia-filtros">
        <label>
          <span>Etapa</span>
          <select value={etapa} onChange={(event) => setEtapa(event.target.value)}>
            <option value="">Todas</option>
            {[...ETAPAS, 'cancelada' as const].map((e) => (
              <option key={e} value={e}>
                {ROTULO_ETAPA[e]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Tipo</span>
          <select value={tipo} onChange={(event) => setTipo(event.target.value)}>
            <option value="">Todos</option>
            {TIPOS.map((t) => (
              <option key={t.valor} value={t.valor}>
                {t.rotulo}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Cliente, NF ou CE</span>
          <input type="search" value={texto} onChange={(event) => setTexto(event.target.value)} />
        </label>
      </div>

      {erro && (
        <p className="alert" role="alert">
          {erro}{' '}
          <button type="button" className="btn ghost small" onClick={() => void carregar()}>
            Tentar de novo
          </button>
        </p>
      )}
      {erroPrazos && (
        <p className="alert" role="alert">
          {erroPrazos} Os avisos de atraso podem não aparecer.
        </p>
      )}
      {lista === null && !erro &&<p className="hint">Carregando anomalias…</p>}
      {lista !== null && lista.length === 0 && (
        <p className="card hint">Nenhuma anomalia encontrada. Clique em "Nova anomalia" para registrar.</p>
      )}
      {lista !== null && lista.length > 0 && (
        <div className="card vendas-lista">
          <table>
            <thead>
              <tr>
                <th>Cliente</th>
                <th>NF</th>
                <th>CE</th>
                <th>Tipo</th>
                <th className="num">Valor faturado</th>
                <th>Etapa</th>
                <th className="num">Dias parada</th>
                <th aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {lista.map((a) => {
                const andamento = emAndamento(a);
                const vermelha = andamento && atrasada(a, prazos ?? {}, agora);
                const alerta = alertaTitulo(a, diasAlerta, agora);
                return (
                  <tr key={a.id} className={vermelha ? 'atrasada' : undefined}>
                    <td>{a.cliente}</td>
                    <td>
                      {a.nf}
                      {alerta && (
                        <span className="anomalia-selo alerta-titulo">
                          {textoVencimento(diasAteVencer(a.vencimento_titulo, agora))}
                        </span>
                      )}
                    </td>
                    <td>{a.ce || '—'}</td>
                    <td>{rotuloTipo(a.tipo)}</td>
                    <td className="num">{fmtMoney(a.valor_faturado)}</td>
                    <td>
                      <span className={`anomalia-selo etapa-${a.etapa}`}>{ROTULO_ETAPA[a.etapa]}</span>
                      {vermelha && <span className="anomalia-selo atraso">Atrasada</span>}
                    </td>
                    <td className="num">{andamento ? diasParada(a, agora) : '—'}</td>
                    <td className="vendas-acoes">
                      <button type="button" className="btn ghost small" onClick={() => setAberta({ id: a.id })}>
                        Abrir
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <CesLidas aoAbrir={(id) => setAberta({ id })} />
      </>
      )}
    </section>
  );
}
