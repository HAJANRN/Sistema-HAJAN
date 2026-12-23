import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, BellOff, CalendarClock, Check, ChevronRight, Info, ReceiptText, X } from 'lucide-react';
import { api, type ListaNotificacoes, type Notificacao } from '../api';
import type { Rota } from '../acessos';
import { db } from '../db';
import { anomaliaDoAviso, type AnomaliaDoAviso } from '../notificacoes/anomalia';
import { avisarForaDaAba, notificacaoDoNavegador } from '../notificacoes/foraDaAba';
import { avisosNovos, maiorId } from '../notificacoes/novas';
import {
  acharPedido,
  juntarAvisos,
  resumirNotificacao,
  type ResumoNotificacao,
} from '../notificacoes/resumo';
import { TYPE_CLASS, TYPE_SOURCE } from '../types';
import { relativeTime } from '../utils';

const INTERVALO_MS = 30_000;
const MAX_POPUPS = 3;

type AvisoJuntado = ReturnType<typeof juntarAvisos<Notificacao>>[number];

interface Props {
  onAbrir: (rota: Rota, pedidoId?: string, semPedido?: string, anomalia?: AnomaliaDoAviso) => void;
}

const ROTA_SEM_PEDIDO = 'cargas#sem-pedido:';
const classeSemPedido = (rota: string | null) => (rota?.startsWith(ROTA_SEM_PEDIDO) ? ' sem-pedido' : '');

/** Sino do topo: contador de não lidas e a lista das notificações da equipe. */
export function Notificacoes({ onAbrir }: Props) {
  const [dados, setDados] = useState<ListaNotificacoes>({ itens: [], naoLidas: 0 });
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [popups, setPopups] = useState<AvisoJuntado[]>([]);
  const caixa = useRef<HTMLDivElement>(null);
  const ultimoVisto = useRef<number | null>(null);
  const [permissao, setPermissao] = useState(() => notificacaoDoNavegador()?.permission);
  // o clique na notificação chega depois: usa sempre o `abrir` atual
  const abrirAtual = useRef<(aviso: AvisoJuntado) => void>(() => {});

  const carregar = useCallback(async () => {
    try {
      const lista = await api.notificacoes();
      const chegaram = avisosNovos(juntarAvisos(lista.itens), ultimoVisto.current);
      ultimoVisto.current = maiorId(lista.itens.map((item) => item.id));
      if (chegaram.length) setPopups((atuais) => [...chegaram, ...atuais].slice(0, MAX_POPUPS));
      for (const aviso of chegaram.slice(0, MAX_POPUPS)) {
        const { titulo, detalhe, pedido } = resumirNotificacao(aviso);
        avisarForaDaAba({
          id: aviso.id,
          titulo: pedido ? `${titulo} · ${TYPE_SOURCE[pedido.tipo]} ${pedido.numero}` : titulo,
          corpo: detalhe,
          abrir: () => abrirAtual.current(aviso),
        });
      }
      setDados(lista);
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
  const abrir = async (
    ids: number[],
    lida: boolean,
    rota: string | null,
    { pedido, nomes }: ResumoNotificacao,
    texto: { titulo: string; mensagem: string },
  ) => {
    if (!lida) void marcar(ids);
    setPopups((atuais) => atuais.filter((p) => !p.ids.some((id) => ids.includes(id))));
    if (!rota) return;
    setAberto(false);
    if (rota.startsWith(ROTA_SEM_PEDIDO)) {
      onAbrir('cargas', undefined, rota.slice(ROTA_SEM_PEDIDO.length));
      return;
    }
    const achado = pedido
      ? acharPedido(await db.orders.where('type').equals(pedido.tipo).toArray(), pedido, nomes)
      : undefined;
    onAbrir(rota as Rota, achado?.id, undefined, rota === 'anomalias' ? (anomaliaDoAviso(texto) ?? undefined) : undefined);
  };

  abrirAtual.current = (aviso) => void abrir(aviso.ids, aviso.lida, aviso.rota, resumirNotificacao(aviso), aviso);

  const permitirForaDaAba = async () => {
    setPermissao(await notificacaoDoNavegador()?.requestPermission());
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
          {permissao === 'default' && (
            <button type="button" className="notif-fora" onClick={() => void permitirForaDaAba()}>
              Avisar fora da aba
            </button>
          )}
          {permissao === 'granted' && <p className="notif-fora-estado">Avisos fora da aba: ligados</p>}
          {permissao === 'denied' && (
            <p className="notif-fora-estado">
              Avisos fora da aba bloqueados. Libere em “Notificações”, no cadeado ao lado do endereço.
            </p>
          )}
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
                const Icone = !tipo
                  ? Info
                  : resumo.titulo === 'Pedido faturado'
                    ? ReceiptText
                    : CalendarClock;
                return (
                  <li key={n.id} className="notif-linha">
                    <button
                      type="button"
                      className={`notif-item${n.lida ? '' : ' nova'}${tipo ? ` ${TYPE_CLASS[tipo]}` : ''}${classeSemPedido(n.rota)}`}
                      onClick={() => void abrir(n.ids, n.lida, n.rota, resumo, n)}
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
                    {!n.lida && (
                      <button
                        type="button"
                        className="notif-lida"
                        title="Marcar como lida"
                        aria-label={`Marcar como lida: ${resumo.titulo}`}
                        onClick={() => void marcar(n.ids)}
                      >
                        <Check size={15} aria-hidden="true" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {createPortal(
        <div className="notif-popups" role="status" aria-live="polite">
          {popups.map((aviso) => {
            const resumo = resumirNotificacao(aviso);
            const tipo = resumo.pedido?.tipo;
            const Icone = !tipo
              ? Info
              : resumo.titulo === 'Pedido faturado'
                ? ReceiptText
                : CalendarClock;
            const fechar = () => setPopups((atuais) => atuais.filter((p) => p.id !== aviso.id));
            return (
              <div key={aviso.id} className={`notif-popup${tipo ? ` ${TYPE_CLASS[tipo]}` : ''}${classeSemPedido(aviso.rota)}`}>
                <button
                  type="button"
                  className="notif-popup-corpo"
                  onClick={() => void abrir(aviso.ids, aviso.lida, aviso.rota, resumo, aviso)}
                >
                  <span className="notif-icone">
                    <Icone size={18} aria-hidden="true" />
                  </span>
                  <span className="notif-corpo">
                    <span className="notif-popup-titulo">
                      {resumo.titulo}
                      {resumo.pedido && (
                        <em>
                          {TYPE_SOURCE[resumo.pedido.tipo]} {resumo.pedido.numero}
                        </em>
                      )}
                    </span>
                    {resumo.detalhe && <span className="notif-popup-texto">{resumo.detalhe}</span>}
                  </span>
                </button>
                <button
                  type="button"
                  className="notif-popup-fechar"
                  aria-label="Fechar aviso"
                  onClick={fechar}
                >
                  <X size={15} aria-hidden="true" />
                </button>
                <span className="notif-popup-tempo" onAnimationEnd={fechar} aria-hidden="true" />
              </div>
            );
          })}
        </div>,
        document.body,
      )}
    </div>
  );
}
