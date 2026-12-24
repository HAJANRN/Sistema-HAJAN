import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { ChevronDown } from 'lucide-react';
import { api } from '../../api';
import { formatarNumero } from '../../emissor/formato';
import { aplicarRelidos, ordenarQuadros, pesoDaInstrucao, quadroAberto, relerQuadros } from '../../emissor/quadros';
import type {
  BaseEmissor,
  InstrucaoJbs,
  InstrucaoMontadaJbs,
  PedidoJbs,
  RecebidoJbs,
  SituacaoDriveInstrucoes,
} from '../../emissor/tipos';
import { LoteDeInstrucoes } from './LoteDeInstrucoes';
import { Avisos, BotoesCarregar, CampoPdf, ContagemStatus, FaixaStatus, SeloStatus, TabelaPrevia } from './jbsComum';

/** "PDF chegou 14:32" hoje; "PDF chegou 03/12 14:32" em outro dia. */
export function textoChegou(iso: string, agora = new Date()): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return 'PDF chegou';
  const dois = (n: number) => String(n).padStart(2, '0');
  const hora = `${dois(data.getHours())}:${dois(data.getMinutes())}`;
  const mesmoDia = data.toDateString() === agora.toDateString();
  return mesmoDia ? `PDF chegou ${hora}` : `PDF chegou ${dois(data.getDate())}/${dois(data.getMonth() + 1)} ${hora}`;
}

export function TabelaInstrucoes({
  instrucoes,
  onCarregarRecebido,
  carregando,
}: {
  instrucoes: InstrucaoJbs[];
  /** Só na lista guardada: mostra a coluna do PDF recebido pelo Gmail. */
  onCarregarRecebido?: (recebido: RecebidoJbs, instrucao: string, instFilial: string) => void;
  carregando?: string | null;
}) {
  return (
    <div className="jbs-tabela-wrap">
      <table className="pedidos-table jbs-tabela">
        <thead>
          <tr>
            {onCarregarRecebido && <th>PDF</th>}
            <th>Situação</th>
            <th>Unidade</th>
            <th>Inst. Filial</th>
            <th>Instrução</th>
            <th>Data instrução</th>
            <th>Embarque → Entrega</th>
            <th>Pedidos JBS (op.)</th>
          </tr>
        </thead>
        <tbody>
          {instrucoes.map((inst) => (
            <tr key={`${inst.instrucao}-${inst.instFilial}-${inst.unidade}`}>
              {onCarregarRecebido && (
                <td>
                  {inst.recebido ? (
                    <BotaoRecebido
                      recebido={inst.recebido}
                      carregando={carregando === inst.recebido.driveId + inst.instrucao + inst.instFilial}
                      bloqueado={carregando !== null}
                      onCarregar={() => onCarregarRecebido(inst.recebido!, inst.instrucao, inst.instFilial)}
                    />
                  ) : (
                    '—'
                  )}
                </td>
              )}
              <td>
                <SeloStatus status={inst.status} />
              </td>
              <td>{inst.unidade}</td>
              <td className="codigo">{inst.instFilial || '—'}</td>
              <td className="codigo">{inst.instrucao || '—'}</td>
              <td>{inst.dtInstrucao || '—'}</td>
              <td>
                {inst.embarque} → {inst.entrega}
              </td>
              <td>{inst.pedidosTexto || inst.pedidosJbs.join(', ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BotaoRecebido({
  recebido,
  carregando,
  bloqueado,
  onCarregar,
}: {
  recebido: RecebidoJbs;
  carregando: boolean;
  /** Outro PDF está carregando: espera terminar. */
  bloqueado?: boolean;
  onCarregar: () => void;
}) {
  return (
    <span className="jbs-recebido" title={recebido.nome}>
      <span className="jbs-recebido-hora">{textoChegou(recebido.recebidoEm)}</span>
      <button type="button" className="btn ghost jbs-recebido-botao" disabled={carregando || bloqueado} onClick={onCarregar}>
        {carregando ? 'Carregando…' : 'Carregar'}
      </button>
    </span>
  );
}

// ---------------------------------------------------------------------------
// 2ª forma: PDF de instrução fechada
// ---------------------------------------------------------------------------

type OrigemDoPdf = { arquivo: File } | { driveId: string };

export interface Enviada {
  /** De onde o PDF veio, para o botão "Atualizar o pedido" ler a instrução de novo. */
  origem?: OrigemDoPdf;
  arquivo: string;
  montado: InstrucaoMontadaJbs | null;
  erro?: string;
  avisos?: string[];
}

const chaveEnviada = (e: Enviada) =>
  e.montado ? `${e.montado.instrucao}|${e.montado.instFilial}` : `arquivo|${e.arquivo}`;

const idQuadro = (instrucao: string, instFilial: string) => `jbs-instrucao-${instrucao}-${instFilial}`;

export function Instrucoes({
  onCarregar,
  versaoLista,
  pedidosGerados,
  quadrosRef: enviadasRef,
  base,
  onGerados,
}: {
  onCarregar: (p: PedidoJbs, c: boolean) => void;
  versaoLista: number;
  /** Muda a cada pedido gerado: a situação das instruções é lida de novo. */
  pedidosGerados: number;
  /** Quadros carregados: guardados acima do formulário, para "Novo pedido" não os apagar. */
  quadrosRef: MutableRefObject<Enviada[]>;
  base: BaseEmissor;
  /** Pedidos gerados em lote, sem passar pelo formulário. */
  onGerados: (numeros: string[]) => void;
}) {
  const [salvas, setSalvas] = useState<InstrucaoJbs[] | null>(null);
  const [foraDaLista, setForaDaLista] = useState<RecebidoJbs[]>([]);
  const [comErro, setComErro] = useState<RecebidoJbs[]>([]);
  const [drive, setDrive] = useState<SituacaoDriveInstrucoes | null>(null);
  const [erroLista, setErroLista] = useState<string | null>(null);
  // enviadasRef é a lista atual, para duas cargas seguidas (Carregar + envio de PDF) não apagarem uma à outra.
  const [enviadas, setEnviadas] = useState<Enviada[]>(() => enviadasRef.current);
  const [substituicoes, setSubstituicoes] = useState<string[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [carregando, setCarregando] = useState<string | null>(null);
  const [procurando, setProcurando] = useState(false);
  const [erroRecebido, setErroRecebido] = useState<string | null>(null);
  // resultado do botão "Atualizar o pedido", por quadro: o cartão some quando o pedido passa a bater
  const [resultados, setResultados] = useState<Record<string, string>>({});
  // quadro aberto; indefinido até alguém abrir ou fechar um
  const [escolhido, setEscolhido] = useState<string | null | undefined>(undefined);

  const carregarLista = useCallback(async () => {
    try {
      const resposta = await api.emissorJbsInstrucoes();
      setSalvas(resposta.instrucoes);
      setForaDaLista(resposta.recebidosForaDaLista ?? []);
      setComErro(resposta.recebidosComErro ?? []);
      setDrive(resposta.drive ?? null);
      setErroLista(null);
    } catch (cause) {
      setErroLista(cause instanceof Error ? cause.message : 'não consegui ler a lista');
    }
  }, []);

  useEffect(() => {
    void carregarLista();
  }, [carregarLista, versaoLista]);

  /** Lê a instrução de novo, da mesma origem (PDF enviado ou recebido pelo Gmail). */
  const lerDeNovo = async ({ montado, origem }: Enviada) => {
    if (!montado || !origem) return null;
    return 'driveId' in origem
      ? api.emissorJbsInstrucaoRecebida(origem.driveId, montado.instrucao, montado.instFilial)
      : (await api.emissorJbsInstrucao(origem.arquivo)).montadas.find(
          (m) => m.instrucao === montado.instrucao && m.instFilial === montado.instFilial,
        );
  };

  // Pedido gerado (no formulário ou em lote): a lista e os quadros já na tela se atualizam sozinhos.
  // Ao voltar de "Novo pedido" (a tela remonta), os quadros guardados também são lidos de novo.
  const releitura = useRef(0);
  const geradosVistos = useRef<number | null>(null);
  useEffect(() => {
    if (geradosVistos.current === pedidosGerados) return;
    const aoMontar = geradosVistos.current === null;
    geradosVistos.current = pedidosGerados;
    const antigos = enviadasRef.current;
    if (!aoMontar) void carregarLista();
    if (!antigos.length) return;
    // só a releitura mais nova vale: a resposta de uma anterior que chegue depois é descartada
    const vez = ++releitura.current;
    void relerQuadros(antigos, lerDeNovo).then(({ quadros, falhas }) => {
      if (vez !== releitura.current) return;
      enviadasRef.current = aplicarRelidos(enviadasRef.current, antigos, quadros);
      setEnviadas(enviadasRef.current);
      if (falhas) setErroRecebido('Não consegui atualizar a situação de uma instrução: envie o PDF de novo.');
    });
    // lerDeNovo só usa a API: o gatilho é o contador
  }, [pedidosGerados, carregarLista]);

  const ler = async (arquivos: File[]) => {
    setOcupado(true);
    const lidas: Enviada[] = [];
    for (const arquivo of arquivos) {
      try {
        const resposta = await api.emissorJbsInstrucao(arquivo);
        if (resposta.montadas.length) {
          for (const montado of resposta.montadas) {
            lidas.push({ arquivo: arquivo.name, origem: { arquivo }, montado, avisos: resposta.avisos });
          }
        } else {
          lidas.push({ arquivo: arquivo.name, montado: null, avisos: resposta.avisos });
        }
      } catch (cause) {
        lidas.push({
          arquivo: arquivo.name,
          montado: null,
          erro: cause instanceof Error ? cause.message : 'não consegui ler o PDF',
        });
      }
    }
    juntar(lidas);
    setOcupado(false);
    void carregarLista();
  };

  // Um quadro por instrução: outro PDF da mesma instrução substitui o anterior (vale o último).
  const juntar = (lidas: Enviada[]) => {
    const trocas: string[] = [];
    const porChave = new Map<string, Enviada>();
    for (const item of [...enviadasRef.current, ...lidas]) {
      const k = chaveEnviada(item);
      const anterior = porChave.get(k);
      if (anterior && anterior.arquivo !== item.arquivo) {
        trocas.push(`${item.arquivo} substituiu ${anterior.arquivo} (mesma instrução).`);
      }
      porChave.delete(k);
      porChave.set(k, item);
    }
    enviadasRef.current = [...porChave.values()];
    setEnviadas(enviadasRef.current);
    setSubstituicoes(trocas);
  };

  /** Carregar um PDF que chegou pelo Gmail: vira um quadro igual ao do envio manual. */
  const carregarRecebido = async (recebido: RecebidoJbs, instrucao: string, instFilial: string) => {
    setCarregando(recebido.driveId + instrucao + instFilial);
    setErroRecebido(null);
    try {
      const montado = await api.emissorJbsInstrucaoRecebida(recebido.driveId, instrucao, instFilial);
      juntar([{ arquivo: recebido.nome, origem: { driveId: recebido.driveId }, montado }]);
      setEscolhido(`${montado.instrucao}|${montado.instFilial}`);
      // Rola até o quadro depois de desenhado.
      window.setTimeout(() => {
        document.getElementById(idQuadro(instrucao, instFilial))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 50);
    } catch (cause) {
      setErroRecebido(`${recebido.nome}: ${cause instanceof Error ? cause.message : 'não consegui carregar o PDF'}`);
    } finally {
      setCarregando(null);
    }
  };

  /** Os quadros do que acabou de sair no lote passam a "já tem pedido": carregar de novo pede confirmação. */
  const marcarGerados = (feitos: { chave: string; numero: string }[]) => {
    const numeroDe = new Map(feitos.map((f) => [f.chave, f.numero]));
    enviadasRef.current = enviadasRef.current.map((e) => {
      const numero = numeroDe.get(chaveEnviada(e));
      return numero && e.montado
        ? { ...e, montado: { ...e.montado, status: { tipo: 'gerado' as const, numeros: [numero] } } }
        : e;
    });
    setEnviadas(enviadasRef.current);
  };

  /** Todos os PDFs que chegaram e ainda não viraram pedido, para o resumo em lote. */
  const carregarTodos = async (lista: InstrucaoJbs[]) => {
    setCarregando('todos');
    setErroRecebido(null);
    const lidas: Enviada[] = [];
    const falhas: string[] = [];
    for (const { recebido, instrucao, instFilial } of lista) {
      if (!recebido) continue;
      try {
        const montado = await api.emissorJbsInstrucaoRecebida(recebido.driveId, instrucao, instFilial);
        lidas.push({ arquivo: recebido.nome, origem: { driveId: recebido.driveId }, montado });
      } catch (cause) {
        falhas.push(`${recebido.nome}: ${cause instanceof Error ? cause.message : 'não consegui carregar o PDF'}`);
      }
    }
    juntar(lidas);
    if (falhas.length) setErroRecebido(falhas.join(' · '));
    setCarregando(null);
  };

  /** Leva ao pedido feito o que esta instrução trouxe e relê a instrução para a situação sair do aviso. */
  const atualizarPedido = async (enviada: Enviada, numero: string, pedidoTodo?: boolean): Promise<string> => {
    const { montado, origem } = enviada;
    if (!montado || !origem) throw new Error('reenvie o PDF da instrução para atualizar o pedido');
    const resultado = await api.emissorJbsAtualizarPedido(numero, montado.instrucao, montado.instFilial, origem, pedidoTodo);
    const feitas = [...new Set(resultado.trocas.map((t) => t.campo))];
    const resumo = feitas.length
      ? `Pedido ${resultado.numero} atualizado: ${feitas.join(', ')}.`
      : `Pedido ${resultado.numero} já estava igual à instrução.`;
    const avisos = [...resultado.avisos];
    try {
      const nova = await lerDeNovo(enviada);
      if (nova) juntar([{ ...enviada, montado: nova }]);
    } catch {
      // o pedido já foi gravado: só a situação na tela ficou para trás
      avisos.push('Não consegui reler a instrução para atualizar o aviso; envie o PDF de novo.');
    }
    void carregarLista();
    const texto = [resumo, ...avisos].join(' ');
    setResultados((atual) => ({ ...atual, [chaveEnviada(enviada)]: texto }));
    return texto;
  };

  const procurarAgora = async () => {
    setProcurando(true);
    setErroRecebido(null);
    try {
      const resposta = await api.emissorJbsSincronizarInstrucoes();
      setDrive(resposta.drive);
    } catch (cause) {
      setErroRecebido(cause instanceof Error ? cause.message : 'não consegui procurar PDFs novos');
    } finally {
      setProcurando(false);
      void carregarLista();
    }
  };

  const pendentes = (salvas ?? []).filter((i) => i.status.tipo !== 'gerado').length;
  const comPdf = (salvas ?? []).filter((i) => i.recebido && i.status.tipo !== 'gerado');
  const chegaram = comPdf.length;
  const quadros = ordenarQuadros(enviadas);
  const aberto = quadroAberto(escolhido, quadros.filter((e) => e.montado).map(chaveEnviada));

  return (
    <div className="jbs-etapa">
      <details className="jbs-detalhes">
        <summary>
          Lista de instruções guardadas ({salvas?.length ?? '…'})
          {pendentes > 0 ? ` · ${pendentes} sem pedido confirmado` : ''}
          {chegaram > 0 ? ` · ${chegaram} PDF(s) chegaram` : ''}
        </summary>
        {erroLista && <p className="alert">{erroLista}</p>}
        {salvas && salvas.length > 0 ? (
          <>
            <ContagemStatus statuses={salvas.map((i) => i.status)} />
            <TabelaInstrucoes instrucoes={salvas} onCarregarRecebido={carregarRecebido} carregando={carregando} />
          </>
        ) : (
          salvas && <p className="hint">Importe o relatório de pedidos JBS para montar a lista.</p>
        )}
      </details>

      {chegaram > 1 && (
        <div className="emissor-acoes">
          <button type="button" className="btn ghost" disabled={carregando !== null} onClick={() => void carregarTodos(comPdf)}>
            {carregando === 'todos' ? 'Carregando…' : `Carregar os ${chegaram} PDFs que chegaram`}
          </button>
        </div>
      )}

      {drive?.configurado && (
        <div className="jbs-procurar">
          <button type="button" className="btn ghost" disabled={procurando || drive.sincronizando} onClick={() => void procurarAgora()}>
            {procurando ? 'Procurando…' : 'Procurar agora'}
          </button>
          {drive.ultima && <span className="hint">{`Última procura ${textoChegou(drive.ultima).replace('PDF chegou ', '')}`}</span>}
        </div>
      )}
      {drive?.erro && <p className="alert">Pasta do Drive: {drive.erro}</p>}
      {erroRecebido && <p className="alert">{erroRecebido}</p>}

      {foraDaLista.length > 0 && (
        <div className="jbs-recebidos">
          <strong>Recebidos sem instrução na lista</strong>
          <ul>
            {foraDaLista.map((r) => (
              <li key={`${r.driveId}|${r.instrucao}|${r.instFilial}`}>
                <span className="codigo">
                  Instrução {r.instrucao} · Inst. Filial {r.instFilial}
                </span>
                <BotaoRecebido
                  recebido={r}
                  carregando={carregando === r.driveId + r.instrucao + r.instFilial}
                  bloqueado={carregando !== null}
                  onCarregar={() => void carregarRecebido(r, r.instrucao ?? '', r.instFilial ?? '')}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
      {comErro.map((r) => (
        <p key={r.driveId} className="alert">
          {r.nome}: {r.erro}
        </p>
      ))}

      <CampoPdf
        rotulo="Escolher PDF(s) de instrução fechada"
        multiplo
        ocupado={ocupado}
        onArquivos={(a) => void ler(a)}
      />
      {substituicoes.map((texto) => (
        <p key={texto} className="hint">
          {texto}
        </p>
      ))}

      <LoteDeInstrucoes
        base={base}
        montadas={enviadas.flatMap((e) => (e.montado ? [{ chave: chaveEnviada(e), montado: e.montado }] : []))}
        onGerados={(feitos) => {
          marcarGerados(feitos);
          onGerados(feitos.map((f) => f.numero));
          void carregarLista();
        }}
      />

      {quadros.map((enviada) => {
        const { arquivo, montado, erro, avisos } = enviada;
        const chave = chaveEnviada(enviada);
        if (!montado) {
          return (
            <section key={chave} className="jbs-instrucao">
              {erro ? (
                <p className="alert">{`${arquivo}: ${erro}`}</p>
              ) : avisos?.length ? (
                <Avisos avisos={avisos} />
              ) : (
                <p className="alert">{`${arquivo}: não encontrei instrução JBS neste PDF.`}</p>
              )}
            </section>
          );
        }
        const estaAberto = aberto === chave;
        const mudou = Boolean(montado.status.alteracoes?.length || montado.status.mudancas?.length);
        return (
          <section
            key={chave}
            id={idQuadro(montado.instrucao, montado.instFilial)}
            className={`jbs-instrucao recolhivel ${montado.status.tipo}`}
          >
            <button
              type="button"
              className="jbs-instrucao-linha"
              aria-expanded={estaAberto}
              title={arquivo}
              onClick={() => setEscolhido(estaAberto ? null : chave)}
            >
              <ChevronDown size={16} aria-hidden="true" />
              <span className="jbs-instrucao-nome">
                <strong>
                  {montado.sigla} · Instrução {montado.instrucao}
                </strong>
                <small>Inst. Filial {montado.instFilial}</small>
              </span>
              <span className="jbs-instrucao-datas">
                {montado.data_embarque} → {montado.data_entrega}
              </span>
              <span className="jbs-instrucao-peso">{formatarNumero(pesoDaInstrucao(montado), 0)} kg</span>
              {mudou && <span className="jbs-selo provavel">JBS mudou</span>}
              <SeloStatus status={montado.status} />
            </button>
            {estaAberto && (
              <>
                <Avisos avisos={avisos ?? []} />
                <FaixaStatus
                  status={montado.status}
                  rotulo="instrução"
                  extra={montado.naLista ? '' : 'Atenção: esta instrução não está na lista guardada (1ª etapa).'}
                  aoAtualizar={enviada.origem ? (numero, pedidoTodo) => atualizarPedido(enviada, numero, pedidoTodo) : undefined}
                />
                {resultados[chave] && !montado.status.alteracoes?.length && (
                  <p className="jbs-alt-resultado ok" role="status">
                    {resultados[chave]}
                  </p>
                )}
                <TabelaPrevia linhas={montado.linhas} modo="instrucao" />
                <Avisos avisos={montado.avisos} />
                <BotoesCarregar pedido={montado} onCarregar={onCarregar} />
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
