import { useCallback, useEffect, useState } from 'react';
import { Check, ChevronDown, CalendarClock } from 'lucide-react';
import { api } from '../api';
import { etapasDaProrrogacao, resumoDasEtapas, type Etapa, type IdEtapa } from '../cargas/etapasProrrogacao';
import type { Order, Prorrogacao } from '../types';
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
  const [leitor, setLeitor] = useState<EstadoLeitor | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let ativo = true;
    // outra pessoa (ou o leitor do Gmail) pode ter mudado o selo desde a última busca
    void atualizarSelos();
    api
      .prorrogacoesDoPedido(order.type, order.number, order.route)
      .then(({ itens: lista }) => ativo && (setItens(lista), setErro('')))
      .catch((e: unknown) => ativo && setErro(e instanceof Error ? e.message : 'Não consegui ler as prorrogações.'));
    api.estadoLeitorGmail().then((estado) => ativo && setLeitor(estado)).catch(() => undefined);
    return () => {
      ativo = false;
    };
  }, [order.type, order.number, order.route, versao]);

  return { itens, leitor, erro, setErro };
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

function Marco({ etapa, numero, children }: { etapa: Etapa; numero: number; children: React.ReactNode }) {
  return (
    <li className={`tempo-etapa ${etapa.estado}`} aria-current={etapa.estado === 'atual' ? 'step' : undefined}>
      <span className="tempo-marca" aria-hidden="true">
        {etapa.estado === 'feita' ? <Check size={14} /> : numero}
      </span>
      <strong>{etapa.titulo}</strong>
      <small>
        {etapa.estado === 'feita' ? quando(etapa.quando) || 'feita' : etapa.estado === 'sem-registro' ? 'sem registro' : etapa.estado === 'atual' ? 'próximo passo' : ''}
      </small>
      {children}
    </li>
  );
}

/** Prorrogação do pedido: um botão discreto que abre as quatro etapas lado a lado. */
export function LinhaDoTempoProrrogacao({ order, versao, aoMudar }: { order: Order; versao: number; aoMudar: () => void }) {
  const [aberta, setAberta] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const { itens, leitor, erro, setErro } = useProrrogacoes(order, versao);
  const selo = useEstadoDoSelo(order);
  const etapas = etapasDaProrrogacao(itens, selo, order.type);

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

  const aguardando = (etapa: 'pedido' | 'chamado') => (
    <Aguardando itens={itens.filter((i) => i.etapa === etapa && i.situacao === 'aguardando')} ocupado={ocupado} onAcao={(id, acao) => void agir(id, acao)} />
  );

  /** Os botões ficam sempre montados: a janela do e-mail continua aberta quando a etapa vira "feita". */
  const acoes: Record<IdEtapa, React.ReactNode> = {
    email: order.type === 'CHQ' ? <BotaoEmailProrrogacao order={order} aoMudar={aoMudar} /> : <BotaoEmailAtraso order={order} aoMudar={aoMudar} />,
    resposta: aguardando('pedido'),
    chamado: (
      <>
        <BotaoChamadoProrrogacao order={order} aoMudar={aoMudar} />
        {aguardando('chamado')}
      </>
    ),
    concluida: <ConcluirProrrogacao order={order} />,
  };

  return (
    <section className="linha-tempo" aria-label="Prorrogação do pedido">
      <button type="button" className={`tempo-abrir ${selo ?? ''}`} aria-expanded={aberta} onClick={() => setAberta(!aberta)}>
        <CalendarClock size={15} aria-hidden="true" />
        {resumoDasEtapas(etapas)}
        <ChevronDown size={15} aria-hidden="true" className="tempo-seta" />
      </button>
      {erro && <p className="hint" role="status">{erro}</p>}
      {aberta && (
        <>
          <ol className="tempo-trilho">
            {etapas.map((etapa, i) => (
              <Marco key={etapa.id} etapa={etapa} numero={i + 1}>
                {acoes[etapa.id]}
              </Marco>
            ))}
          </ol>
          {leitor && <p className="hint">{textoDoLeitor(leitor)}</p>}
        </>
      )}
    </section>
  );
}
