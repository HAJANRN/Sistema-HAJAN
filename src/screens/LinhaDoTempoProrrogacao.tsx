import { useCallback, useEffect, useState } from 'react';
import { Check, ChevronDown, CalendarClock, Mail } from 'lucide-react';
import { api } from '../api';
import { buscaNoGmail } from '../cargas/conversaProrrogacao';
import { etapasDaProrrogacao, feitasAoClicar, resumoDasLinhas, type Etapa, type IdEtapa, type Marca as MarcaManual } from '../cargas/etapasProrrogacao';
import type { LinhaProrrogacao, Order, Prorrogacao } from '../types';
import { BotaoChamadoProrrogacao } from './ChamadoProrrogacao';
import { BotaoEmailAtraso } from './EmailAtraso';
import { BotaoEmailProrrogacao } from './EmailProrrogacao';
import { atualizarSelos, ConcluirProrrogacao, useEstadoDoSelo } from './SeloProrrogacao';
import '../linha-do-tempo.css';

type EstadoLeitor = Awaited<ReturnType<typeof api.estadoLeitorGmail>>;
type Acao = 'respondida' | 'cancelar';

const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');

function textoDoLeitor(leitor: EstadoLeitor): string {
  if (!leitor.ligado) return 'Aviso automático de resposta: desligado';
  const ultima = leitor.ultimaVerificacao ? `última verificação ${quando(leitor.ultimaVerificacao)}` : 'ainda não verificou';
  return `Aviso automático de resposta: ligado, ${ultima}${leitor.ultimoErro ? ` · ${leitor.ultimoErro}` : ''}`;
}

function useProrrogacoes(order: Order, versao: number) {
  const [itens, setItens] = useState<Prorrogacao[]>([]);
  const [marca, setMarca] = useState<MarcaManual | null>(null);
  const [leitor, setLeitor] = useState<EstadoLeitor | null>(null);
  const [linhas, setLinhas] = useState<LinhaProrrogacao[]>([]);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let ativo = true;
    // outra pessoa (ou o leitor do Gmail) pode ter mudado o selo desde a última busca
    void atualizarSelos();
    api
      .prorrogacoesDoPedido(order.type, order.number, order.route)
      .then(({ itens: lista, marca: atual, linhas: montadas }) => ativo && (setItens(lista), setMarca(atual), setLinhas(montadas ?? []), setErro('')))
      .catch((e: unknown) => ativo && setErro(e instanceof Error ? e.message : 'Não consegui ler as prorrogações.'));
    api.estadoLeitorGmail().then((estado) => ativo && setLeitor(estado)).catch(() => undefined);
    return () => {
      ativo = false;
    };
  }, [order.type, order.number, order.route, versao]);

  return { itens, marca, linhas, leitor, erro, setErro };
}

/** Situação dos envios ainda sem resposta de uma etapa, com marcar e cancelar. */
function Aguardando({ itens, ocupado, onAcao }: { itens: Prorrogacao[]; ocupado: boolean; onAcao: (id: number, acao: Acao) => void }) {
  return itens.map((item) => (
    <div key={item.id} className="tempo-aguardando">
      <span>Aguardando resposta · NF {item.notas.join(', ') || '—'}</span>
      <button type="button" className="link" disabled={ocupado} onClick={() => onAcao(item.id, 'respondida')}>
        Marcar como respondida
      </button>
      <button type="button" className="link" disabled={ocupado} onClick={() => onAcao(item.id, 'cancelar')}>
        Cancelar
      </button>
    </div>
  ));
}

function detalhe(etapa: Etapa): string {
  if (etapa.estado === 'sem-registro') return 'sem registro';
  if (etapa.estado === 'atual') return 'próximo passo';
  if (etapa.estado !== 'feita') return '';
  if (etapa.quando) return quando(etapa.quando);
  return etapa.por ? `marcada por ${etapa.por}` : 'feita';
}

interface PropsDoMarco {
  etapa: Etapa;
  numero: number;
  ocupado: boolean;
  onMarcar: () => void;
  children: React.ReactNode;
}

function Marco({ etapa, numero, ocupado, onMarcar, children }: PropsDoMarco) {
  const dica = etapa.estado === 'feita' ? `Voltar para "${etapa.titulo}"` : `Marcar "${etapa.titulo}" como feita`;
  return (
    <li className={`tempo-etapa ${etapa.estado}`} aria-current={etapa.estado === 'atual' ? 'step' : undefined}>
      <button type="button" className="tempo-marca" title={dica} aria-label={dica} disabled={ocupado} onClick={onMarcar}>
        {etapa.estado === 'feita' ? <Check size={14} aria-hidden="true" /> : numero}
      </button>
      <strong>{etapa.titulo}</strong>
      <small>{detalhe(etapa)}</small>
      {children}
    </li>
  );
}

/** Prorrogações do pedido: um botão discreto que abre uma linha de quatro etapas para cada uma. */
export function LinhaDoTempoProrrogacao({ order, versao, aoMudar }: { order: Order; versao: number; aoMudar: () => void }) {
  const [aberta, setAberta] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const { itens, marca, linhas, leitor, erro, setErro } = useProrrogacoes(order, versao);
  const selo = useEstadoDoSelo(order);

  // sem nenhum registro, mostra uma linha vazia com a marca feita no pedido
  const vazia: LinhaProrrogacao = { id: 0, notas: [], ids: [], marca };
  const trilhos = (linhas.length ? linhas : [vazia]).map((linha) => {
    const registros = linha.id ? itens.filter((i) => linha.ids.includes(i.id)) : itens;
    const concluida = linha.marca?.feitas === 4 && registros.every((r) => r.criadaEm <= (linha.marca?.em ?? ''));
    const seloDaLinha = linhas.length > 1 ? (concluida ? 'prorrogado' : null) : selo;
    return { linha, registros, etapas: etapasDaProrrogacao(registros, seloDaLinha, order.type, linha.marca) };
  });

  const agir = useCallback(
    async (id: number, acao: Acao) => {
      setOcupado(true);
      setErro('');
      try {
        await (acao === 'respondida' ? api.marcarProrrogacaoRespondida(id) : api.cancelarProrrogacao(id));
        aoMudar();
      } catch (e) {
        setErro(e instanceof Error ? e.message : 'Não consegui atualizar a prorrogação.');
      } finally {
        setOcupado(false);
      }
    },
    [aoMudar, setErro],
  );

  const marcar = async (linha: number, feitas: number) => {
    setOcupado(true);
    setErro('');
    try {
      await api.marcarEtapaProrrogacao({ tipo: order.type, numero: String(order.number), rota: order.route, linha, feitas });
      aoMudar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não consegui marcar a etapa.');
    } finally {
      setOcupado(false);
    }
  };

  const acoesDa = ({ linha, registros, etapas }: (typeof trilhos)[number]): Record<IdEtapa, React.ReactNode> => {
    const aguardando = (etapa: 'pedido' | 'chamado') => (
      <Aguardando itens={registros.filter((i) => i.etapa === etapa && i.situacao === 'aguardando')} ocupado={ocupado} onAcao={(id, acao) => void agir(id, acao)} />
    );
    return {
      email: null,
      resposta: aguardando('pedido'),
      chamado: (
        <>
          <BotaoChamadoProrrogacao order={order} linha={linha.id ? linha : undefined} aoMudar={aoMudar} />
          {aguardando('chamado')}
        </>
      ),
      concluida: etapas[3].estado === 'feita' ? null : <ConcluirProrrogacao order={order} linha={linha.id} notas={linha.notas} aoMudar={aoMudar} />,
    };
  };

  const BotaoDoEmail = order.type === 'CHQ' ? BotaoEmailProrrogacao : BotaoEmailAtraso;

  return (
    <section className="linha-tempo" aria-label="Prorrogação do pedido">
      <button type="button" className={`tempo-abrir ${selo ?? ''}`} aria-expanded={aberta} onClick={() => setAberta(!aberta)}>
        <CalendarClock size={15} aria-hidden="true" />
        {resumoDasLinhas(trilhos.map((t) => t.etapas))}
        <ChevronDown size={15} aria-hidden="true" className="tempo-seta" />
      </button>
      {erro && <p className="hint" role="status">{erro}</p>}
      {aberta && (
        <>
          {trilhos.map((trilho, n) => {
            const acoes = acoesDa(trilho);
            return (
              // pela posição: as linhas novas entram no fim, e a janela aberta numa linha não fecha
              <div key={n} className="tempo-linha">
                {trilho.linha.id > 0 && (
                  <header>
                    <h4>
                      {trilhos.length > 1 && `Prorrogação ${n + 1} · `}NF {trilho.linha.notas.join(', ')}
                    </h4>
                    <a className="btn ghost small" href={buscaNoGmail(trilho.linha.notas)} target="_blank" rel="noopener noreferrer">
                      <Mail size={14} aria-hidden="true" />
                      Ir para o e-mail
                    </a>
                  </header>
                )}
                <ol className="tempo-trilho">
                  {trilho.etapas.map((etapa, i) => (
                    <Marco
                      key={etapa.id}
                      etapa={etapa}
                      numero={i + 1}
                      ocupado={ocupado}
                      onMarcar={() => void marcar(trilho.linha.id, feitasAoClicar(trilho.etapas, i))}
                    >
                      {acoes[etapa.id]}
                    </Marco>
                  ))}
                </ol>
              </div>
            );
          })}
          {/* um só, sempre no mesmo lugar: a janela do e-mail continua aberta quando a linha nasce */}
          <BotaoDoEmail order={order} aoMudar={aoMudar} rotulo={linhas.length ? 'Nova prorrogação' : undefined} />
          <p className="hint">Clique no círculo de uma etapa para marcar ou voltar.</p>
          {leitor && <p className="hint">{textoDoLeitor(leitor)}</p>}
        </>
      )}
    </section>
  );
}
