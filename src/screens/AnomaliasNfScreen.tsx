import { ArrowDown, ArrowUp } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type AnomaliaPrazos } from '../api';
import { ORDENS, montarFila, ordenarFila, type Ordem } from '../anomalias/fila';
import { alertaTitulo, atrasada, diaBrasil, diasParada, ETAPAS, TIPOS, type Anomalia, type EtapaAnomalia } from '../anomalias/regras';
import { emAndamento, ROTULO_ETAPA, rotuloTipo } from '../anomalias/rotulos';
import { fmtMoney } from '../utils';
import { CabecalhoAba } from './anomalias/CabecalhoAba';
import { CesLidas } from './anomalias/CesLidas';
import { ImportarAppSheet } from './anomalias/ImportarAppSheet';
import { avisarPendencias } from './anomalias/pendencias';
import { FichaAnomalia } from './anomalias/FichaAnomalia';
import { acharAnomalia, type AnomaliaDoAviso } from '../notificacoes/anomalia';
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
export function AnomaliasNfScreen({ abrirAlvo, aoAbrirAlvo }: { abrirAlvo?: AnomaliaDoAviso | null; aoAbrirAlvo?: () => void }) {
  const [lista, setLista] = useState<Anomalia[] | null>(null);
  const [prazos, setPrazos] = useState<AnomaliaPrazos | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [erroPrazos, setErroPrazos] = useState<string | null>(null);
  const [etapa, setEtapa] = useState<EtapaAnomalia | ''>('');
  const [soAtrasadas, setSoAtrasadas] = useState(false);
  const [tipo, setTipo] = useState('');
  const [ordem, setOrdem] = useState<Ordem>({ campo: 'parada', inverso: false });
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
      const dados = await api.anomalias({ etapa: '', tipo: '', q: busca });
      if (pedido !== ultimoPedido.current) return;
      setLista(dados);
      setErro(null);
    } catch (cause) {
      if (pedido !== ultimoPedido.current) return;
      setErro(mensagem(cause, 'não consegui carregar as anomalias'));
    }
  }, [busca]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  useEffect(() => {
    api
      .anomaliaPrazos()
      .then(setPrazos)
      .catch((cause) => setErroPrazos(mensagem(cause, 'não consegui carregar os prazos')));
  }, []);

  // clique num aviso: abre a anomalia de que ele fala; se não houver, fica na lista
  useEffect(() => {
    if (!abrirAlvo) return;
    let ativo = true;
    api
      .anomalias({ etapa: '', tipo: '', q: '' })
      .then((todas) => {
        if (!ativo) return;
        const achada = acharAnomalia(todas, abrirAlvo);
        setAberta(achada ? { id: achada.id } : null);
        aoAbrirAlvo?.();
      })
      .catch((cause) => {
        if (ativo) setErro(mensagem(cause, 'não consegui abrir a anomalia do aviso'));
      });
    return () => {
      ativo = false;
    };
  }, [abrirAlvo, aoAbrirAlvo]);

  if (aberta) {
    return (
      <section className="vendas-screen">
        <FichaAnomalia key={aberta.id ?? 'nova'} id={aberta.id} onVoltar={() => setAberta(null)} onMudou={() => { void carregar(); avisarPendencias(); }} />
      </section>
    );
  }

  const agora = new Date();
  const diasAlerta = prazos?.alerta_titulo_dias ?? DIAS_ALERTA_PADRAO;
  const fila = montarFila((lista ?? []).filter((a) => !tipo || a.tipo === tipo), { etapa, soAtrasadas, buscando: Boolean(busca) }, prazos ?? {}, agora);
  const filtrando = Boolean(tipo || busca || etapa || soAtrasadas);
  const limparFiltros = () => {
    setTipo('');
    setTexto('');
    setBusca('');
    setEtapa('');
    setSoAtrasadas(false);
  };
  const escolherEtapa = (nova: EtapaAnomalia) => {
    setSoAtrasadas(false);
    setEtapa((atual) => (atual === nova ? '' : nova));
  };
  const botaoEtapa = (e: EtapaAnomalia) => (
    <button key={e} type="button" aria-pressed={etapa === e} className={fila.porEtapa[e] ? '' : 'vazia'} onClick={() => escolherEtapa(e)}>
      <strong>{fila.porEtapa[e]}</strong>
      <span>{ROTULO_ETAPA[e]}</span>
    </button>
  );

  return (
    <section className="vendas-screen">
      <CabecalhoAba
        titulo="Anomalias de notas fiscais"
        resumo={lista === null ? undefined : `${fila.emAndamento} em andamento · ${fila.atrasadas} atrasada${fila.atrasadas === 1 ? '' : 's'}`}
      >
        <div className="segmented" role="group" aria-label="Seções">
          {ABAS.map((a) => (
            <button key={a.valor} type="button" className={aba === a.valor ? 'active' : ''} aria-pressed={aba === a.valor} onClick={() => setAba(a.valor)}>
              {a.rotulo}
            </button>
          ))}
        </div>
        <button type="button" className="btn" onClick={() => setAberta({ id: null })}>
          Nova anomalia
        </button>
      </CabecalhoAba>

      {aba === 'prazos' && <PrazosAnomalias onSalvo={setPrazos} />}
      {aba === 'painel' && (
        <>
          <PainelAnomalias />
        </>
      )}

      {aba === 'lista' && (
      <>
      <div className="anom-etapas" role="group" aria-label="Etapas">
        <div className="anom-fluxo">{ETAPAS.slice(0, -1).map(botaoEtapa)}</div>
        <div className="anom-fim">
          {botaoEtapa('encerrada')}
          {botaoEtapa('cancelada')}
          <button
            type="button"
            className={`atrasadas${fila.atrasadas ? '' : ' vazia'}`}
            aria-pressed={soAtrasadas}
            onClick={() => {
              setEtapa('');
              setSoAtrasadas((v) => !v);
            }}
          >
            <strong>{fila.atrasadas}</strong>
            <span>Atrasadas</span>
          </button>
        </div>
      </div>

      <section className="toolbar anomalia-filtros">
        <label>
          <span>Cliente, NF ou CE</span>
          <input type="search" value={texto} onChange={(event) => setTexto(event.target.value)} />
        </label>
        <div className="anom-chips" role="group" aria-label="Filtrar pelo tipo">
          <b>Tipo</b>
          {[{ valor: '', rotulo: 'Todos' }, ...TIPOS].map((t) => (
            <button key={t.valor} type="button" aria-pressed={tipo === t.valor} onClick={() => setTipo(t.valor)}>
              {t.rotulo}
              <em>{t.valor ? (lista ?? []).filter((a) => a.tipo === t.valor).length : (lista ?? []).length}</em>
            </button>
          ))}
        </div>
        <div className="anom-chips" role="group" aria-label="Ordenar">
          <b>Ordenar</b>
          {ORDENS.map((o) => {
            const ativo = ordem.campo === o.campo;
            return (
              <button key={o.campo} type="button" aria-pressed={ativo} onClick={() => setOrdem({ campo: o.campo, inverso: ativo && !ordem.inverso })}>
                {o.rotulo}
                {ativo && (ordem.inverso ? <ArrowUp size={12} aria-label="invertido" /> : <ArrowDown size={12} aria-hidden="true" />)}
              </button>
            );
          })}
        </div>
      </section>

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
      {lista !== null && fila.linhas.length === 0 && (
        <section className="empty">
          <h3>{filtrando ? 'Nada encontrado' : lista.length === 0 ? 'Nenhuma anomalia registrada' : 'Nada em andamento'}</h3>
          {filtrando ? (
            <button type="button" className="btn small ghost" onClick={limparFiltros}>
              Limpar filtros
            </button>
          ) : (
            <button type="button" className="btn small" onClick={() => setAberta({ id: null })}>
              Nova anomalia
            </button>
          )}
        </section>
      )}
      {fila.linhas.length > 0 && (
        <div className="pedidos-table-wrap vendas-lista">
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
              {ordenarFila(fila.linhas, ordem).map((a) => {
                const andamento = emAndamento(a);
                const vermelha = andamento && atrasada(a, prazos ?? {}, agora);
                const alerta = alertaTitulo(a, diasAlerta, agora);
                return (
                  <tr key={a.id} className={vermelha ? 'atrasada' : undefined}>
                    <td data-rotulo="Cliente">{a.cliente}</td>
                    <td data-rotulo="NF">
                      {a.nf}
                      {alerta && (
                        <span className="anomalia-selo alerta-titulo">
                          {textoVencimento(diasAteVencer(a.vencimento_titulo, agora))}
                        </span>
                      )}
                    </td>
                    <td data-rotulo="CE">{a.ce || '—'}</td>
                    <td data-rotulo="Tipo">{rotuloTipo(a.tipo)}</td>
                    <td className="num" data-rotulo="Valor faturado">{fmtMoney(a.valor_faturado)}</td>
                    <td data-rotulo="Etapa">
                      <span className={`anomalia-selo etapa-${a.etapa}`}>{ROTULO_ETAPA[a.etapa]}</span>
                      {vermelha && <span className="anomalia-selo atraso">Atrasada</span>}
                    </td>
                    <td className="num" data-rotulo="Dias parada">{andamento ? diasParada(a, agora) : '—'}</td>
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
      <CesLidas aoAbrir={(id) => setAberta({ id })} aoMudar={() => { void carregar(); avisarPendencias(); }} />
      <ImportarAppSheet aoMudar={() => { void carregar(); avisarPendencias(); }} />
      </>
      )}
    </section>
  );
}
