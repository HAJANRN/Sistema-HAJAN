import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type { Order, Prorrogacao } from '../types';

type EstadoLeitor = Awaited<ReturnType<typeof api.estadoLeitorGmail>>;

const ETAPA: Record<Prorrogacao['etapa'], string> = { pedido: '1º e-mail', chamado: 'Chamado' };
const SITUACAO: Record<Prorrogacao['situacao'], string> = { aguardando: 'Aguardando resposta', respondida: 'Respondida', cancelada: 'Cancelada' };

const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');

/** Há 1º e-mail respondido e nenhum chamado ainda: é a hora de abrir o chamado. */
export function precisaAbrirChamado(itens: Prorrogacao[]): boolean {
  const respondido = itens.some((i) => i.etapa === 'pedido' && i.situacao === 'respondida');
  return respondido && !itens.some((i) => i.etapa === 'chamado' && i.situacao !== 'cancelada');
}

function textoDoLeitor(leitor: EstadoLeitor | null): string {
  if (!leitor) return '';
  if (!leitor.ligado) return 'Aviso automático: desligado';
  const ultima = leitor.ultimaVerificacao ? `última verificação ${quando(leitor.ultimaVerificacao)}` : 'ainda não verificou';
  return `Aviso automático: ligado, ${ultima}`;
}

function LinhaProrrogacao({ item, ocupado, onAcao }: { item: Prorrogacao; ocupado: boolean; onAcao: (acao: 'respondida' | 'cancelar') => void }) {
  return (
    <li className={`prorrogacao-linha ${item.situacao}`}>
      <strong>{ETAPA[item.etapa]}</strong>
      <span>NF {item.notas.join(', ') || '—'}</span>
      <span>{SITUACAO[item.situacao]} · {quando(item.situacao === 'respondida' ? item.respondidaEm : item.criadaEm)}</span>
      {item.situacao === 'aguardando' && (
        <span className="prorrogacao-acoes">
          <button type="button" className="btn ghost" disabled={ocupado} onClick={() => onAcao('respondida')}>
            Marcar como respondida
          </button>
          <button type="button" className="btn ghost" disabled={ocupado} onClick={() => onAcao('cancelar')}>
            Cancelar
          </button>
        </span>
      )}
    </li>
  );
}

/** Prorrogações registradas do pedido (charque e SPG); some quando não há nenhuma. */
export function ProrrogacoesDoPedido({ order, aoMudar, versao = 0 }: { order: Order; aoMudar?: () => void; versao?: number }) {
  const [itens, setItens] = useState<Prorrogacao[]>([]);
  const [leitor, setLeitor] = useState<EstadoLeitor | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    let ativo = true;
    api
      .prorrogacoesDoPedido(order.type, order.number, order.route)
      .then(({ itens: lista }) => ativo && (setItens(lista), setErro('')))
      .catch((e: unknown) => ativo && setErro(e instanceof Error ? e.message : 'Não consegui ler as prorrogações.'));
    api.estadoLeitorGmail().then((estado) => ativo && setLeitor(estado)).catch(() => undefined);
    return () => {
      ativo = false;
    };
  }, [order.type, order.number, order.route, versao]);

  const agir = useCallback(
    async (id: number, acao: 'respondida' | 'cancelar') => {
      setOcupado(true);
      setErro('');
      try {
        await (acao === 'respondida' ? api.marcarProrrogacaoRespondida(id) : api.cancelarProrrogacao(id));
        aoMudar?.();
      } catch (e) {
        setErro(e instanceof Error ? e.message : 'Não consegui atualizar a prorrogação.');
      } finally {
        setOcupado(false);
      }
    },
    [aoMudar],
  );

  if (!itens.length && !erro) return null;
  return (
    <section className="prorrogacoes-pedido" aria-label="Prorrogações do pedido">
      <h4>Prorrogações</h4>
      {precisaAbrirChamado(itens) && <p className="prorrogacao-destaque" role="status">Respondido — abrir chamado</p>}
      <ul>
        {itens.map((item) => (
          <LinhaProrrogacao key={item.id} item={item} ocupado={ocupado} onAcao={(acao) => void agir(item.id, acao)} />
        ))}
      </ul>
      {erro && <p className="hint" role="status">{erro}</p>}
      {leitor && <p className="hint">{textoDoLeitor(leitor)}{leitor.ultimoErro ? ` · ${leitor.ultimoErro}` : ''}</p>}
    </section>
  );
}
