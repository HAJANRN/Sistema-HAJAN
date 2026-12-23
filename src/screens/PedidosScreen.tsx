import { Download, ChevronRight, MapPin, Search } from 'lucide-react';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { api, type EmissorPedido } from '../api';
import { TYPE_CLASS, TYPE_SOURCE } from '../types';
import { fmtDate, todayISO } from '../utils';
import { PERIODOS, type Periodo } from '../periodo';
import {
  CAMPOS_ORDEM,
  TIPOS_EMITIDOS,
  agruparPorDia,
  diaDaEmissao,
  ordenarPedidos,
  type CampoOrdem,
  type Ordem,
  contarPorTipo,
  filtrarPedidos,
  limitesDosPedidos,
  resumoClientes,
  rotuloDia,
  tipoDoPedido,
  type FiltroTipo,
} from '../pedidos/emitidos';

const COLUNAS = 6;
import { AcoesDoPedido } from './AcoesDoPedido';
import { SeloCorrigido } from './SeloCorrigido';
import type { CorrecaoAlvo } from './EmissorPedidoScreen';

const plural = (total: number, singular: string, varios: string) => `${total} ${total === 1 ? singular : varios}`;

const chaveDo = (pedido: EmissorPedido) => `${pedido.numero}-${pedido.tipo}-${pedido.criadoEm ?? pedido.entrega}`;

const idDetalhe = (chave: string) => `emitidos-detalhe-${chave.replace(/[^\w-]/g, '_')}`;

function TipoPill({ categoria }: { categoria: string }) {
  const tipo = tipoDoPedido(categoria);
  if (!tipo) return <span className="type-pill">{categoria}</span>;
  return (
    <span className={`type-pill ${TYPE_CLASS[tipo]}`} title={categoria}>
      {TYPE_SOURCE[tipo]}
    </span>
  );
}

function ClientesResumidos({ clientes }: { clientes: string[] }) {
  if (clientes.length === 0) return <span className="emitidos-vazio">—</span>;
  const { visiveis, restantes } = resumoClientes(clientes);
  return (
    <span className="emitidos-clientes" title={clientes.join('\n')}>
      <span className="emitidos-cliente-nome">{visiveis[0]}</span>
      {restantes > 0 && <span className="emitidos-mais">+{restantes}</span>}
    </span>
  );
}

/** Destinos do pedido aberto: cliente, cidade e, quando entrega em outra loja, o destino. */
function DestinosDoPedido({ pedido }: { pedido: EmissorPedido }) {
  const paradas = pedido.paradas ?? pedido.clientes.map((cliente) => ({ destino: '', cliente, cidade: null }));
  if (paradas.length === 0) return <p className="emitidos-sem-destino">Este pedido não tem destinos registrados.</p>;
  return (
    <ol className="emitidos-destinos">
      {paradas.map((parada, indice) => {
        const nome = parada.cliente || parada.destino || '—';
        const destinoDiferente =
          parada.destino && parada.destino !== nome && parada.destino.toUpperCase() !== 'SEM DESTINO';
        return (
          <li key={`${indice}-${nome}`}>
            <span className="emitidos-ordem">{indice + 1}</span>
            <span className="emitidos-destino-texto">
              <strong>{nome}</strong>
              {destinoDiferente && <span className="emitidos-entrega-em">Entrega em {parada.destino}</span>}
            </span>
            {parada.cidade && (
              <span className="emitidos-cidade">
                <MapPin size={13} aria-hidden="true" />
                {parada.cidade}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function BaixarPdf({ pedido }: { pedido: EmissorPedido }) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const baixar = async () => {
    setOcupado(true);
    setErro(null);
    try {
      // O mesmo número pode existir em categorias diferentes.
      await api.baixarPdfDoPedido(pedido.numero, pedido.tipo, pedido.unidade.replace(/^R0 /, ''), pedido.embarque ?? '');
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não consegui baixar o PDF.');
    } finally {
      setOcupado(false);
    }
  };
  return (
    <div className="pedido-acoes">
      <button type="button" className="btn small" disabled={ocupado} onClick={() => void baixar()}>
        <Download size={13} aria-hidden="true" /> {ocupado ? 'Baixando…' : 'Baixar PDF'}
      </button>
      {erro && <p className="alert">{erro}</p>}
    </div>
  );
}

interface Props {
  /** Só quem pode gerar pedido vê o botão. */
  podeCorrigir: (tipo: string) => boolean;
  onCorrigir: (alvo: CorrecaoAlvo) => void;
  /** O selo "Corrigido" é só da TI. */
  verCorrecoes: boolean;
}

export function PedidosScreen({ podeCorrigir, onCorrigir, verCorrecoes }: Props) {
  const [periodo, setPeriodo] = useState<Periodo | null>('30d');
  const inicial = limitesDosPedidos('30d', todayISO());
  const [de, setDe] = useState(inicial.de);
  const [ate, setAte] = useState(inicial.ate);
  const [busca, setBusca] = useState('');
  const [tipo, setTipo] = useState<FiltroTipo>('todos');
  const [ordem, setOrdem] = useState<Ordem>({ campo: 'entrega', desc: true });
  const [aberto, setAberto] = useState<string | null>(null);
  const [lista, setLista] = useState<EmissorPedido[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  // sobe depois de renumerar ou excluir, para ler a lista de novo
  const [recarga, setRecarga] = useState(0);

  const escolherPeriodo = (opcao: Periodo) => {
    const faixa = limitesDosPedidos(opcao, todayISO());
    setPeriodo(opcao);
    setDe(faixa.de);
    setAte(faixa.ate);
  };

  const periodoInvalido = de > ate;

  useEffect(() => {
    if (periodoInvalido) return;
    let ativo = true;
    setErro(null);
    setLista(null);
    api
      .emissorPedidos(de, ate)
      .then((resposta) => {
        if (ativo) setLista(resposta.pedidos);
      })
      .catch((causa: unknown) => {
        if (!ativo) return;
        setLista([]);
        setErro(causa instanceof Error ? causa.message : 'Não foi possível carregar os pedidos.');
      });
    return () => {
      ativo = false;
    };
  }, [de, ate, periodoInvalido, recarga]);

  const contagem = useMemo(() => contarPorTipo(lista ?? []), [lista]);
  const pedidos = useMemo(() => (lista ? filtrarPedidos(lista, { termo: busca, tipo }) : null), [lista, busca, tipo]);
  // por número não há dia para agrupar: a lista sai corrida
  const dias = useMemo(() => {
    if (!pedidos) return [];
    const emOrdem = ordenarPedidos(pedidos, ordem);
    return ordem.campo === 'numero' ? [{ data: null, pedidos: emOrdem }] : agruparPorDia(emOrdem, ordem.campo);
  }, [pedidos, ordem]);

  const resumo = useMemo(() => {
    if (!pedidos) return null;
    const clientes = new Set<string>();
    let destinos = 0;
    for (const pedido of pedidos) {
      pedido.clientes.forEach((cliente) => clientes.add(cliente));
      destinos += pedido.destinos;
    }
    return { pedidos: pedidos.length, destinos, clientes: clientes.size };
  }, [pedidos]);

  const filtrando = Boolean(busca.trim()) || tipo !== 'todos';
  const limparFiltros = () => {
    setBusca('');
    setTipo('todos');
  };

  return (
    <>
      <section className="panel emitidos-resumo">
        <div className="panel-head">
          <div aria-live="polite">
            <span className="eyebrow">
              Entregas de {fmtDate(de) || '—'} a {fmtDate(ate) || '—'}
            </span>
            <h2>{resumo ? plural(resumo.pedidos, 'pedido', 'pedidos') : 'Carregando…'}</h2>
            <p className="panel-sub">
              {resumo
                ? `${plural(resumo.destinos, 'destino', 'destinos')} · ${plural(resumo.clientes, 'cliente', 'clientes')}${filtrando ? ' · com filtro' : ''}`
                : 'Buscando os pedidos gerados no Emissor.'}
            </p>
          </div>
          <div className="panel-head-side">
            <div className="segmented" role="group" aria-label="Período das entregas">
              {PERIODOS.map((opcao) => (
                <button
                  key={opcao.id}
                  type="button"
                  className={periodo === opcao.id ? 'active' : ''}
                  aria-pressed={periodo === opcao.id}
                  onClick={() => escolherPeriodo(opcao.id)}
                >
                  {opcao.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="toolbar">
        <div className="toolbar-linha">
          <div className="segmented" role="group" aria-label="Filtrar pelo tipo do pedido">
            {(['todos', ...TIPOS_EMITIDOS] as FiltroTipo[]).map((opcao) => (
              <button
                key={opcao}
                type="button"
                className={tipo === opcao ? 'active' : ''}
                aria-pressed={tipo === opcao}
                disabled={opcao !== 'todos' && contagem[opcao] === 0 && tipo !== opcao}
                onClick={() => setTipo(opcao)}
              >
                {opcao === 'todos' ? 'Todos' : TYPE_SOURCE[opcao]}
                <span className="emitidos-contagem">{contagem[opcao]}</span>
              </button>
            ))}
          </div>
          <label className="search-campo">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              className="search"
              aria-label="Pesquisar pedidos"
              placeholder="Número, unidade, cliente ou cidade"
              value={busca}
              onChange={(evento) => setBusca(evento.target.value)}
            />
          </label>
        </div>
        <div className="toolbar-linha toolbar-filtros">
          <label className="periodo-jump">
            <span>Entregas de</span>
            <input
              type="date"
              value={de}
              max={ate}
              onChange={(evento) => {
                setDe(evento.target.value);
                setPeriodo(null);
              }}
            />
          </label>
          <label className="periodo-jump">
            <span>até</span>
            <input
              type="date"
              value={ate}
              min={de}
              onChange={(evento) => {
                setAte(evento.target.value);
                setPeriodo(null);
              }}
            />
          </label>
          <label className="periodo-jump">
            <span>Ordenar por</span>
            <select value={ordem.campo} onChange={(evento) => setOrdem({ ...ordem, campo: evento.target.value as CampoOrdem })}>
              {CAMPOS_ORDEM.map(([campo, rotulo]) => (
                <option key={campo} value={campo}>
                  {rotulo}
                </option>
              ))}
            </select>
          </label>
          <label className="periodo-jump">
            <span>Sentido</span>
            <select value={ordem.desc ? 'desc' : 'asc'} onChange={(evento) => setOrdem({ ...ordem, desc: evento.target.value === 'desc' })}>
              <option value="desc">{ordem.campo === 'numero' ? 'Maior primeiro' : 'Mais recente primeiro'}</option>
              <option value="asc">{ordem.campo === 'numero' ? 'Menor primeiro' : 'Mais antigo primeiro'}</option>
            </select>
          </label>
          {filtrando && (
            <button type="button" className="limpar-filtros" onClick={limparFiltros}>
              Limpar filtros
            </button>
          )}
        </div>
      </section>

      {periodoInvalido ? (
        <section className="empty">
          <h3>A data final é anterior à inicial</h3>
          <p>Ajuste o período para ver os pedidos.</p>
        </section>
      ) : erro ? (
        <section className="empty" role="alert">
          <h3>Não foi possível carregar os pedidos</h3>
          <p>{erro}</p>
        </section>
      ) : pedidos === null ? (
        <section className="empty" aria-busy="true">
          <h3>Carregando os pedidos…</h3>
        </section>
      ) : pedidos.length === 0 ? (
        <section className="empty">
          <h3>{filtrando ? 'Nenhum pedido com estes filtros' : 'Nenhum pedido neste período'}</h3>
          <p>
            {filtrando
              ? 'Troque o tipo ou a busca, ou limpe os filtros.'
              : 'Os pedidos aparecem aqui quando o PDF é gerado no Emissor. A data usada é a de entrega.'}
          </p>
          {filtrando && (
            <button type="button" className="btn" onClick={limparFiltros}>
              Limpar filtros
            </button>
          )}
        </section>
      ) : (
        <div className="pedidos-table-wrap">
          <table className="pedidos-table emitidos-tabela">
            <thead>
              <tr>
                <th>Pedido</th>
                <th>Unidade</th>
                <th>Emissão</th>
                <th>Embarque</th>
                <th>Destinos</th>
                <th>Clientes</th>
              </tr>
            </thead>
            {dias.map((dia) => (
              <tbody key={dia.data ?? 'sem-data'}>
                <tr className="emitidos-dia">
                  <th colSpan={COLUNAS} scope="rowgroup">
                    <span className="emitidos-dia-data">
                      {ordem.campo === 'numero'
                        ? 'Por número'
                        : `${ordem.campo === 'emissao' ? 'Emissão · ' : ordem.campo === 'embarque' ? 'Embarque · ' : ''}${rotuloDia(dia.data, 'Sem data')}`}
                    </span>
                    <span className="emitidos-dia-total">{plural(dia.pedidos.length, 'pedido', 'pedidos')}</span>
                  </th>
                </tr>
                {dia.pedidos.map((pedido) => {
                  const chave = chaveDo(pedido);
                  const estaAberto = aberto === chave;
                  const alternar = () => setAberto(estaAberto ? null : chave);
                  // arrastar para copiar o número ou o cliente não abre nem fecha a linha
                  const clicarLinha = () => {
                    if (window.getSelection()?.toString()) return;
                    alternar();
                  };
                  return (
                    <Fragment key={chave}>
                      <tr className={`emitidos-linha${estaAberto ? ' aberta' : ''}`} onClick={clicarLinha}>
                        <td>
                          <button
                            type="button"
                            className="emitidos-abrir"
                            aria-expanded={estaAberto}
                            aria-controls={estaAberto ? idDetalhe(chave) : undefined}
                            aria-label={`${estaAberto ? 'Fechar' : 'Ver'} destinos do pedido ${pedido.numero}`}
                            onClick={(evento) => {
                              evento.stopPropagation();
                              alternar();
                            }}
                          >
                            <ChevronRight size={15} aria-hidden="true" className="emitidos-seta" />
                            <span className="pedido-num">{pedido.numero}</span>
                          </button>{' '}
                          <TipoPill categoria={pedido.tipo} />
                          {verCorrecoes && <SeloCorrigido numero={pedido.numero} categoria={pedido.tipo} />}
                        </td>
                        <td className="pedido-unidade">{pedido.unidade || '—'}</td>
                        <td className="pedido-data">{fmtDate(diaDaEmissao(pedido.criadoEm)) || '—'}</td>
                        <td className="pedido-data">{fmtDate(pedido.embarque) || '—'}</td>
                        <td className="pedido-destinos">{pedido.destinos}</td>
                        <td className="pedidos-clientes">
                          <ClientesResumidos clientes={pedido.clientes} />
                        </td>
                      </tr>
                      {estaAberto && (
                        <tr className="emitidos-detalhe" id={idDetalhe(chave)}>
                          <td colSpan={COLUNAS}>
                            <DestinosDoPedido pedido={pedido} />
                            <div className="emitidos-acoes">
                              <BaixarPdf pedido={pedido} />
                              {podeCorrigir(pedido.tipo) && (
                                <button
                                  type="button"
                                  className="btn ghost small"
                                  onClick={() => onCorrigir({ numero: pedido.numero, tipo: pedido.tipo })}
                                >
                                  Corrigir pedido
                                </button>
                              )}
                              <AcoesDoPedido
                                numero={pedido.numero}
                                categoria={pedido.tipo}
                                onRenumerar={async (novo) => {
                                  const { avisos } = await api.renumerarEmitido(pedido.numero, pedido.tipo, novo);
                                  setRecarga((n) => n + 1);
                                  return avisos;
                                }}
                                onExcluir={async () => {
                                  const { avisos } = await api.excluirEmitido(pedido.numero, pedido.tipo);
                                  setRecarga((n) => n + 1);
                                  return avisos;
                                }}
                              />
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </>
  );
}
