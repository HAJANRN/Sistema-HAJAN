import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BellOff, CalendarClock, ChevronRight, Info, ReceiptText } from 'lucide-react';
import { api, type ListaNotificacoes } from '../api';
import type { Rota } from '../acessos';
import { db } from '../db';
import { acharPedido, juntarAvisos, resumirNotificacao, type ResumoNotificacao } from '../notificacoes/resumo';
import { TYPE_CLASS, TYPE_SOURCE } from '../types';
import { relativeTime } from '../utils';

const INTERVALO_MS = 60_000;

interface Props {
  onAbrir: (rota: Rota, pedidoId?: string) => void;
}

/** Sino do topo: contador de não lidas e a lista das notificações da equipe. */
export function Notificacoes({ onAbrir }: Props) {
  const [dados, setDados] = useState<ListaNotificacoes>({ itens: [], naoLidas: 0 });
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const caixa = useRef<HTMLDivElement>(null);

  const carregar = useCallback(async () => {
    try {
      setDados(await api.notificacoes());
      setErro(null);
    } catch (cause) {
      setErro(cause instanceof Error ? cause.message : 'Não consegui carregar as notificações.');
    }
  }, []);

  useEffect(() => {
    void carregar();
    const relogio = window.setInterval(() => void carregar(), INTERVALO_MS);
    return () => window.clearInterval(relogio);
  }, [carregar]);

  useEffect(() => {
    if (!aberto) return;
    const fora = (evento: MouseEvent) => {
      if (!caixa.current?.contains(evento.target as Node)) setAberto(false);
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  const marcar = async (ids: number[] | null) => {
    try {
      setDados(await api.marcarNotificacoesLidas(ids));
    } catch (cause) {
      setErro(cause instanceof Error ? cause.message : 'Não consegui marcar como lida.');
    }
  };

  const avisos = juntarAvisos(dados.itens);
  const novas = avisos.filter((a) => !a.lida).length;

  /** Marca como lido e vai direto ao pedido do aviso; sem ele neste aparelho, à tela. */
  const abrir = async (ids: number[], lida: boolean, rota: string | null, { pedido, nomes }: ResumoNotificacao) => {
    if (!lida) void marcar(ids);
    if (!rota) return;
    setAberto(false);
    const achado = pedido
      ? acharPedido(await db.orders.where('type').equals(pedido.tipo).toArray(), pedido, nomes)
      : undefined;
    onAbrir(rota as Rota, achado?.id);
  };

  return (
    <div className="notif" ref={caixa}>
      <button
        type="button"
        className="notif-sino"
        aria-label={`Notificações${novas ? ` (${novas} não lidas)` : ''}`}
        aria-expanded={aberto}
        onClick={() => setAberto((atual) => !atual)}
      >
        <Bell size={18} aria-hidden="true" />
        {novas > 0 && <span className="notif-contador">{novas > 99 ? '99+' : novas}</span>}
      </button>
      {aberto && (
        <div className="notif-painel" role="dialog" aria-label="Notificações">
          <div className="notif-cabeca">
            <strong>Notificações</strong>
            {novas > 0 && (
              <button type="button" className="notif-limpar" onClick={() => void marcar(null)}>
                Marcar como lidas
              </button>
            )}
          </div>
          {erro && <p className="alert">{erro}</p>}
          {avisos.length === 0 ? (
            <p className="notif-vazio">
              <BellOff size={22} aria-hidden="true" />
              Tudo em dia
            </p>
          ) : (
            <ul className="notif-lista">
              {avisos.map((n) => {
                const resumo = resumirNotificacao(n);
                const tipo = resumo.pedido?.tipo;
                const Icone = !tipo ? Info : resumo.titulo === 'Pedido faturado' ? ReceiptText : CalendarClock;
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      className={`notif-item${n.lida ? '' : ' nova'}${tipo ? ` ${TYPE_CLASS[tipo]}` : ''}`}
                      onClick={() => void abrir(n.ids, n.lida, n.rota, resumo)}
                    >
                      <span className="notif-icone">
                        <Icone size={17} aria-hidden="true" />
                      </span>
                      <span className="notif-corpo">
                        <span className="notif-titulo">
                          {resumo.titulo}
                          {resumo.pedido && (
                            <em>
                              {TYPE_SOURCE[resumo.pedido.tipo]} {resumo.pedido.numero}
                            </em>
                          )}
                        </span>
                        {resumo.detalhe && <span className="notif-texto">{resumo.detalhe}</span>}
                      </span>
                      <span className="notif-lado">
                        <span className="notif-quando">{relativeTime(n.criadaEm)}</span>
                        {n.rota && <ChevronRight size={15} aria-hidden="true" />}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
