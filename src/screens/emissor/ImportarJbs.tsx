import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch } from 'react';
import { FileUp } from 'lucide-react';
import { api } from '../../api';
import type { Acao } from '../../emissor/estado';
import { formatarMoeda, formatarNumero } from '../../emissor/formato';
import type {
  BaseEmissor,
  InstrucaoJbs,
  InstrucaoMontadaJbs,
  LinhaJbs,
  PedidoJbs,
  RecebidoJbs,
  RelatorioJbs,
  SituacaoDriveInstrucoes,
  StatusJbs,
} from '../../emissor/tipos';
import { SolicitarInstrucoes } from './SolicitarInstrucoes';

interface Props {
  dispatch: Dispatch<Acao>;
  base: BaseEmissor;
}

type Aba = 'relatorio' | 'instrucoes';

const ROTULO_CONTAGEM: Record<StatusJbs['tipo'], string> = {
  gerado: 'com pedido',
  provavel: 'provável',
  pendente: 'sem pedido',
};

function textoStatus(status: StatusJbs): string {
  const numeros = status.numeros.join(', ');
  if (status.tipo === 'gerado') return `Pedido gerado · nº ${numeros}`;
  if (status.tipo === 'provavel') return `Provável · nº ${numeros}`;
  return 'Sem pedido';
}

function SeloStatus({ status }: { status: StatusJbs }) {
  return <span className={`jbs-selo ${status.tipo}`}>{textoStatus(status)}</span>;
}

function ContagemStatus({ statuses }: { statuses: StatusJbs[] }) {
  const totais = { gerado: 0, provavel: 0, pendente: 0 };
  for (const status of statuses) totais[status.tipo] += 1;
  const tipos = (Object.keys(totais) as StatusJbs['tipo'][]).filter((tipo) => totais[tipo] > 0);
  if (!tipos.length) return null;
  return (
    <div className="jbs-contagem">
      {tipos.map((tipo) => (
        <span key={tipo} className={`jbs-selo ${tipo}`}>
          {totais[tipo]} {ROTULO_CONTAGEM[tipo]}
        </span>
      ))}
    </div>
  );
}

/** Faixa no topo do grupo/instrução: já existe pedido HAJAN para ele? */
function FaixaStatus({ status, rotulo, extra }: { status: StatusJbs; rotulo: string; extra?: string }) {
  const numeros = status.numeros.join(', ');
  let titulo: string;
  let detalhe: string;
  if (status.tipo === 'gerado') {
    titulo = `Pedido já gerado para esta ${rotulo}: nº ${numeros}`;
    detalhe = 'Gerar de novo cria outro pedido com o próximo número.';
  } else if (status.tipo === 'provavel') {
    titulo = `Possível pedido já gerado: nº ${numeros}`;
    detalhe = 'Mesma unidade e mesmas datas, mas sem ligação pelo nº do pedido JBS. Confira antes de gerar.';
  } else {
    titulo = `Nenhum pedido HAJAN para esta ${rotulo} ainda`;
    detalhe = 'Pronto para carregar.';
  }
  return (
    <div className={`jbs-faixa ${status.tipo}`}>
      <div>
        <strong>{titulo}</strong>
        <small>{extra ? `${detalhe} ${extra}` : detalhe}</small>
        {status.mudancas?.map((mudanca) => (
          <small key={mudanca} className="jbs-mudanca" role="alert">
            {mudanca}
          </small>
        ))}
      </div>
      <SeloStatus status={status} />
    </div>
  );
}

function TabelaPrevia({ linhas, modo }: { linhas: LinhaJbs[]; modo: 'grupo' | 'instrucao' }) {
  return (
    <div className="jbs-tabela-wrap">
      <table className="pedidos-table jbs-tabela">
        <thead>
          <tr>
            <th>Entrega</th>
            <th>Escala</th>
            <th>Pedido JBS</th>
            {modo === 'grupo' ? <th>Op.</th> : <th>Representante</th>}
            <th>Cliente</th>
            <th>Destino</th>
            <th>Itens</th>
            <th className="num">Peso (kg)</th>
            {modo === 'grupo' && <th className="num">Valor</th>}
            {modo === 'grupo' && <th>Situação</th>}
          </tr>
        </thead>
        <tbody>
          {linhas.map((linha) => (
            <tr key={`${linha.entrega}-${linha.pedidoJbs}`}>
              <td className="codigo">{linha.entrega}</td>
              <td>{linha.escala || '—'}</td>
              <td className="codigo">{linha.pedidoJbs}</td>
              {modo === 'grupo' ? <td>{linha.operacao ?? '—'}</td> : <td>{linha.representante || '—'}</td>}
              <td className="jbs-cliente">{linha.cliente}</td>
              <td className="jbs-cliente">{linha.destino || '—'}</td>
              <td className="jbs-itens">{linha.itens || '—'}</td>
              <td className="num">{formatarNumero(linha.peso, modo === 'instrucao' ? 3 : 0)}</td>
              {modo === 'grupo' && <td className="num">{formatarMoeda(linha.valor)}</td>}
              {modo === 'grupo' && <td>{linha.situacao || '—'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Avisos({ avisos }: { avisos: string[] }) {
  if (!avisos.length) return null;
  return (
    <ul className="jbs-avisos">
      {avisos.map((aviso) => (
        <li key={aviso}>{aviso}</li>
      ))}
    </ul>
  );
}

/**
 * "Carregar com o próximo nº" (primário) e "Só carregar entregas". Com pedido já feito, os dois só
 * aparecem depois de marcar "Gerar mesmo assim": o segundo também leva a gerar um número novo.
 */
function BotoesCarregar({
  pedido,
  onCarregar,
}: {
  pedido: PedidoJbs;
  onCarregar: (pedido: PedidoJbs, comNumero: boolean) => void;
}) {
  // Guarda o pedido confirmado: outro grupo ou outro PDF volta a pedir a confirmação.
  const [confirmado, setConfirmado] = useState<PedidoJbs | null>(null);
  const jaGerado = pedido.status.tipo === 'gerado';
  return (
    <div className="jbs-botoes">
      {jaGerado && (
        <label className="jbs-confirmar">
          <input
            type="checkbox"
            checked={confirmado === pedido}
            onChange={(event) => setConfirmado(event.target.checked ? pedido : null)}
          />
          <span>Gerar mesmo assim (já existe nº {pedido.status.numeros.join(', ')})</span>
        </label>
      )}
      {(!jaGerado || confirmado === pedido) && (
        <>
          <button
            type="button"
            className={jaGerado ? 'btn ghost' : 'btn'}
            onClick={() => onCarregar(pedido, true)}
            title="Carrega entregas, datas, unidade e observação, com o próximo nº da série, A/C Kassius e local Natal."
          >
            {`Carregar com o próximo nº${pedido.numero ? ` (${pedido.numero})` : ''}`}
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => onCarregar(pedido, false)}
            title="Substitui entregas, datas, unidade e observação; mantém nº, A/C e local do pedido atual."
          >
            Só carregar entregas
          </button>
        </>
      )}
    </div>
  );
}

function CampoPdf({
  rotulo,
  multiplo,
  ocupado,
  onArquivos,
}: {
  rotulo: string;
  multiplo?: boolean;
  ocupado: boolean;
  onArquivos: (arquivos: File[]) => void;
}) {
  return (
    <label className={`jbs-arquivo ${ocupado ? 'ocupado' : ''}`}>
      <FileUp size={18} aria-hidden="true" />
      <span>{ocupado ? 'Lendo o PDF…' : rotulo}</span>
      <input
        type="file"
        accept="application/pdf,.pdf"
        multiple={multiplo}
        disabled={ocupado}
        onChange={(event) => {
          const arquivos = [...(event.target.files ?? [])];
          // Limpa o campo para o mesmo arquivo poder ser enviado de novo.
          event.target.value = '';
          if (arquivos.length) onArquivos(arquivos);
        }}
      />
    </label>
  );
}

// ---------------------------------------------------------------------------
// 1ª forma: relatório "Pedido Comercial"
// ---------------------------------------------------------------------------

function Relatorio({
  onCarregar,
  onLido,
}: {
  onCarregar: (pedido: PedidoJbs, comNumero: boolean) => void;
  onLido: () => void;
}) {
  const [relatorio, setRelatorio] = useState<RelatorioJbs | null>(null);
  const [arquivo, setArquivo] = useState('');
  // muda a cada leitura: o mesmo nome de arquivo pode trazer outro relatório
  const [leitura, setLeitura] = useState(0);
  const [indice, setIndice] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const ler = async (arquivos: File[]) => {
    const [pdf] = arquivos;
    setOcupado(true);
    setErro(null);
    try {
      const lido = await api.emissorJbsRelatorio(pdf);
      setRelatorio(lido);
      setArquivo(pdf.name);
      setLeitura((n) => n + 1);
      setIndice(0);
      onLido();
    } catch (cause) {
      setErro(cause instanceof Error ? cause.message : 'não consegui ler o PDF');
    } finally {
      setOcupado(false);
    }
  };

  const grupo = relatorio?.grupos[indice];

  return (
    <div className="jbs-etapa">
      <p className="hint">
        Lê os pedidos de Operação 3 e 9 do relatório “Pedido Comercial” e agrupa por embarque, entrega, unidade e
        Inst. Filial; a ordem das entregas segue a Escala.
      </p>
      <CampoPdf rotulo="Escolher o relatório “Pedido Comercial” (PDF)" ocupado={ocupado} onArquivos={(a) => void ler(a)} />
      {erro && (
        <p className="alert" role="alert">
          {erro}
        </p>
      )}

      {relatorio && (
        <>
          <p className="jbs-resumo">
            <strong>{arquivo}</strong> · {relatorio.total} pedido(s) lidos · {relatorio.grupos.length} grupo(s) de
            Operação 3/9 · {relatorio.ignorados.length} ignorado(s)
          </p>
          {relatorio.avisos.map((aviso) => (
            <p key={aviso} className="hint">
              {aviso}
            </p>
          ))}
          {!relatorio.total && <p className="alert">Não encontrei pedidos comerciais JBS neste PDF.</p>}
          {relatorio.total > 0 && !relatorio.grupos.length && (
            <p className="alert">Li {relatorio.total} pedido(s), mas nenhum é de Operação 3 ou 9.</p>
          )}

          {grupo && (
            <>
              <ContagemStatus statuses={relatorio.grupos.map((g) => g.status)} />
              <label className="jbs-campo">
                <span>Grupo (embarque, entrega, unidade e Inst. Filial)</span>
                <select value={indice} onChange={(event) => setIndice(Number(event.target.value))}>
                  {relatorio.grupos.map((g, i) => (
                    <option key={g.rotulo + i} value={i}>
                      {{ gerado: '✅', provavel: '🟡', pendente: '🆕' }[g.status.tipo]} {g.rotulo}
                      {g.status.numeros.length ? ` · HAJAN nº ${g.status.numeros.join(', ')}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <FaixaStatus status={grupo.status} rotulo="carga" />
              <TabelaPrevia linhas={grupo.linhas} modo="grupo" />
              <Avisos avisos={grupo.avisos} />
              <BotoesCarregar key={indice} pedido={grupo} onCarregar={onCarregar} />
            </>
          )}

          {relatorio.total > 0 && (
            <details className="jbs-detalhes" open>
              <summary>Instruções CXS · Operação 3 e 9 ({relatorio.instrucoes.length})</summary>
              {relatorio.instrucoes.length ? (
                <>
                  <ContagemStatus statuses={relatorio.instrucoes.map((i) => i.status)} />
                  <TabelaInstrucoes instrucoes={relatorio.instrucoes} />
                  <SolicitarInstrucoes key={leitura} instrucoes={relatorio.instrucoes} />
                  {relatorio.salvas > 0 && (
                    <p className="hint">
                      {relatorio.salvas} instrução(ões) guardada(s) na lista. Envie o PDF de cada instrução em
                      “Instruções fechadas” para montar o pedido.
                    </p>
                  )}
                </>
              ) : (
                <p className="hint">Nenhum pedido CXS de Operação 3 ou 9 tem instrução neste PDF.</p>
              )}
            </details>
          )}

          {relatorio.ignorados.length > 0 && (
            <details className="jbs-detalhes">
              <summary>Pedidos ignorados ({relatorio.ignorados.length})</summary>
              <div className="jbs-tabela-wrap">
                <table className="pedidos-table jbs-tabela">
                  <thead>
                    <tr>
                      <th>Pedido JBS</th>
                      <th>Op.</th>
                      <th>Terceiro</th>
                      <th>Motivo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {relatorio.ignorados.map((item, i) => (
                      <tr key={`${item.pedidoJbs}-${i}`}>
                        <td className="codigo">{item.pedidoJbs}</td>
                        <td>{item.operacao ?? '—'}</td>
                        <td>{item.terceiro}</td>
                        <td>{item.motivo}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </>
      )}
    </div>
  );
}

/** "PDF chegou 14:32" hoje; "PDF chegou 03/12 14:32" em outro dia. */
export function textoChegou(iso: string, agora = new Date()): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return 'PDF chegou';
  const dois = (n: number) => String(n).padStart(2, '0');
  const hora = `${dois(data.getHours())}:${dois(data.getMinutes())}`;
  const mesmoDia = data.toDateString() === agora.toDateString();
  return mesmoDia ? `PDF chegou ${hora}` : `PDF chegou ${dois(data.getDate())}/${dois(data.getMonth() + 1)} ${hora}`;
}

function TabelaInstrucoes({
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

interface Enviada {
  arquivo: string;
  montado: InstrucaoMontadaJbs | null;
  erro?: string;
}

const chaveEnviada = (e: Enviada) =>
  e.montado ? `${e.montado.instrucao}|${e.montado.instFilial}` : `arquivo|${e.arquivo}`;

const idQuadro = (instrucao: string, instFilial: string) => `jbs-instrucao-${instrucao}-${instFilial}`;

function Instrucoes({
  onCarregar,
  versaoLista,
}: {
  onCarregar: (p: PedidoJbs, c: boolean) => void;
  versaoLista: number;
}) {
  const [salvas, setSalvas] = useState<InstrucaoJbs[] | null>(null);
  const [foraDaLista, setForaDaLista] = useState<RecebidoJbs[]>([]);
  const [comErro, setComErro] = useState<RecebidoJbs[]>([]);
  const [drive, setDrive] = useState<SituacaoDriveInstrucoes | null>(null);
  const [erroLista, setErroLista] = useState<string | null>(null);
  const [enviadas, setEnviadas] = useState<Enviada[]>([]);
  // Lista atual, para duas cargas seguidas (Carregar + envio de PDF) não apagarem uma à outra.
  const enviadasRef = useRef<Enviada[]>([]);
  const [substituicoes, setSubstituicoes] = useState<string[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [carregando, setCarregando] = useState<string | null>(null);
  const [procurando, setProcurando] = useState(false);
  const [erroRecebido, setErroRecebido] = useState<string | null>(null);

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

  const ler = async (arquivos: File[]) => {
    setOcupado(true);
    const lidas: Enviada[] = [];
    for (const arquivo of arquivos) {
      try {
        const resposta = await api.emissorJbsInstrucao(arquivo);
        if (resposta.montadas.length) {
          for (const montado of resposta.montadas) lidas.push({ arquivo: arquivo.name, montado });
        } else {
          lidas.push({ arquivo: arquivo.name, montado: null });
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
      juntar([{ arquivo: recebido.nome, montado }]);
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
  const chegaram = (salvas ?? []).filter((i) => i.recebido && i.status.tipo !== 'gerado').length;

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

      {drive?.configurado && (
        <div className="jbs-procurar">
          <button type="button" className="btn ghost" disabled={procurando || drive.sincronizando} onClick={() => void procurarAgora()}>
            {procurando ? 'Procurando…' : 'Procurar agora'}
          </button>
          <span className="hint">
            PDFs que o Leandro responde no Gmail chegam sozinhos
            {drive.ultima ? ` · última procura ${textoChegou(drive.ultima).replace('PDF chegou ', '')}` : ''}
          </span>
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

      <p className="hint">
        Monta o pedido pela Escala. Pedidos de outros representantes entram como ESC, só com o peso bruto.
      </p>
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

      {enviadas.map((enviada) => {
        const { arquivo, montado, erro } = enviada;
        return (
        <section
          key={chaveEnviada(enviada)}
          id={montado ? idQuadro(montado.instrucao, montado.instFilial) : undefined}
          className="jbs-instrucao"
        >
          {!montado ? (
            <p className="alert">{erro ? `${arquivo}: ${erro}` : `${arquivo}: não encontrei instrução JBS neste PDF.`}</p>
          ) : (
            <>
              <header className="jbs-instrucao-topo">
                <strong>
                  Instrução {montado.instrucao} · Inst. Filial {montado.instFilial} · {montado.sigla}
                </strong>
                <span>
                  embarque {montado.data_embarque} → entrega {montado.data_entrega} · {montado.categoria} ·{' '}
                  <span className="codigo">{arquivo}</span>
                </span>
              </header>
              <FaixaStatus
                status={montado.status}
                rotulo="instrução"
                extra={montado.naLista ? '' : 'Atenção: esta instrução não está na lista guardada (1ª etapa).'}
              />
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

export function ImportarJbs({ dispatch, base }: Props) {
  const [aba, setAba] = useState<Aba>('relatorio');
  const [mensagem, setMensagem] = useState<string | null>(null);
  // Ler um relatório atualiza a lista guardada que a aba de instruções mostra.
  const [versaoLista, setVersaoLista] = useState(0);

  const carregar = (pedido: PedidoJbs, comNumero: boolean) => {
    dispatch({ tipo: 'aplicarJbs', pedido, comNumero, base });
    setMensagem(
      `${pedido.entregas.length} entrega(s) carregada(s) no formulário${
        comNumero && pedido.numero ? ` com o nº ${pedido.numero}` : ''
      }. Confira cliente, itens, preços e datas e clique em “Gerar pedido”.`,
    );
  };

  return (
    <section className="card emissor-jbs">
      <div className="jbs-topo">
        <h2>Importar pedidos JBS (PDF)</h2>
        <div className="segmented" role="tablist" aria-label="Tipo de PDF da JBS">
          <button
            type="button"
            role="tab"
            aria-selected={aba === 'relatorio'}
            className={aba === 'relatorio' ? 'active' : ''}
            onClick={() => setAba('relatorio')}
          >
            Relatório de pedidos
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={aba === 'instrucoes'}
            className={aba === 'instrucoes' ? 'active' : ''}
            onClick={() => setAba('instrucoes')}
          >
            Instruções fechadas
          </button>
        </div>
      </div>

      {mensagem && (
        <p className="jbs-carregado" role="status">
          {mensagem}
        </p>
      )}

      {/* As duas abas ficam montadas: trocar de aba não perde o PDF já lido. */}
      <div hidden={aba !== 'relatorio'}>
        <Relatorio onCarregar={carregar} onLido={() => setVersaoLista((n) => n + 1)} />
      </div>
      <div hidden={aba !== 'instrucoes'}>
        <Instrucoes onCarregar={carregar} versaoLista={versaoLista} />
      </div>
    </section>
  );
}
