import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { api, type ListaNotificacoes } from '../api';
import type { Rota } from '../acessos';

const INTERVALO_MS = 60_000;

const quando = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

interface Props {
  onAbrir: (rota: Rota) => void;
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

  return (
    <div className="notif" ref={caixa}>
      <button
        type="button"
        className="notif-sino"
        aria-label={`Notificações${dados.naoLidas ? ` (${dados.naoLidas} não lidas)` : ''}`}
        aria-expanded={aberto}
        onClick={() => setAberto((atual) => !atual)}
      >
        <Bell size={18} aria-hidden="true" />
        {dados.naoLidas > 0 && <span className="notif-contador">{dados.naoLidas > 99 ? '99+' : dados.naoLidas}</span>}
      </button>
      {aberto && (
        <div className="notif-painel" role="dialog" aria-label="Notificações">
          <div className="notif-cabeca">
            <strong>Notificações</strong>
            {dados.naoLidas > 0 && (
              <button type="button" className="btn ghost small" onClick={() => void marcar(null)}>
                Marcar todas como lidas
              </button>
            )}
          </div>
          {erro && <p className="alert">{erro}</p>}
          {dados.itens.length === 0 ? (
            <p className="notif-vazio">Nenhuma notificação.</p>
          ) : (
            <ul className="notif-lista">
              {dados.itens.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    className={`notif-item${n.lida ? '' : ' nova'}`}
                    onClick={() => {
                      if (!n.lida) void marcar([n.id]);
                      if (n.rota) {
                        onAbrir(n.rota as Rota);
                        setAberto(false);
                      }
                    }}
                  >
                    <span className="notif-titulo">{n.titulo}</span>
                    {n.mensagem && <span className="notif-texto">{n.mensagem}</span>}
                    <span className="notif-quando">{quando(n.criadaEm)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
